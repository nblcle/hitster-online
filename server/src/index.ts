import { config as loadEnv } from 'dotenv';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { existsSync } from 'fs';
import { randomUUID } from 'crypto';
import { join, resolve } from 'path';

// Load server/.env even when started from repo root (e.g. npx tsx server/src/index.ts)
for (const envPath of [
  resolve(__dirname, '..', '.env'),
  resolve(__dirname, '..', '..', '..', '.env'),
  resolve(process.cwd(), 'server', '.env'),
  resolve(process.cwd(), '.env'),
]) {
  if (existsSync(envPath)) {
    loadEnv({ path: envPath });
    break;
  }
}
import {
  CARDS_TO_WIN_DEFAULT,
  CARDS_TO_WIN_MIN,
  CHALLENGE_WINDOW_MS as DEFAULT_CHALLENGE_WINDOW_MS,
  FLIP_REVEAL_DISPLAY_MS as DEFAULT_FLIP_REVEAL_DISPLAY_MS,
  TURN_PLACE_TIMEOUT_MS as DEFAULT_TURN_PLACE_TIMEOUT_MS,
} from '../../shared/constants';
import type { Socket } from 'socket.io';
import type {
  ServerToClientEvents,
  ClientToServerEvents,
  SocketAuth,
  RoundConfig,
  Challenge,
  Room,
  Card,
  CardHidden,
  LanAddressResponse,
} from '../../shared/types';
import { createSpotifyClient } from './spotify/client';
import {
  fetchEmbedPreviewUrl,
  isSpotifyTrackPageUrl,
  isValidSpotifyTrackId,
} from './spotify/embedPreview';
import { RoomStore } from './rooms/store';
import { findLanAddress } from './lanAddress';
import * as engine from './game/engine';
import * as gameLog from './game/gameLog';
import { applyReleaseYears, importReleaseYears } from './game/releaseYears';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

const app = express();
const httpServer = createServer(app);

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    methods: ['GET', 'POST'],
  },
});

app.use(cors());
app.use(express.json());

const store = new RoomStore();
const spotify = createSpotifyClient();

// In TEST_MODE the challenge window is much shorter to keep tests fast
const CHALLENGE_WINDOW_MS =
  process.env.TEST_MODE === 'true' ? 500 : DEFAULT_CHALLENGE_WINDOW_MS;
const FLIP_REVEAL_DISPLAY_MS =
  process.env.TEST_MODE === 'true' ? 300 : DEFAULT_FLIP_REVEAL_DISPLAY_MS;

// socketId → { sessionId, roomCode }
const socketSession = new Map<string, { sessionId: string; roomCode: string }>();

// roomCode → remaining deck
const liveDecks = new Map<string, ReturnType<typeof engine.drawCard>['remaining']>();

// roomCode → card drawn this turn (not yet flipped)
const pendingCards = new Map<string, ReturnType<typeof engine.drawCard>['card']>();

// roomCode → per-turn challenge list (separate from room state to avoid type pollution)
const pendingChallenges = new Map<string, Challenge[]>();

// roomCode → cards last shown in the owner's track preview (target of a release-year upload)
const previewedCards = new Map<string, Card[]>();

// roomCode → corrected release years by trackId, applied to every deck the room loads
const correctedYears = new Map<string, Map<string, number>>();

// roomCode → challenge window timer
const challengeTimers = new Map<string, ReturnType<typeof setTimeout>>();
const flipAdvanceTimers = new Map<string, ReturnType<typeof setTimeout>>();

// roomCode → pending empty-room deletion timer
const pendingDeletes = new Map<string, ReturnType<typeof setTimeout>>();
const EMPTY_ROOM_TTL_MS = process.env.TEST_MODE === 'true' ? 5_000 : 60_000;

// Upper bound for a round without a playlist (Spotify search returns 10 tracks per request)
const MAX_RANDOM_TRACKS = 300;

// Disconnect: auto-skip after this delay if still in place phase
const TURN_TIMEOUT_MS = process.env.TEST_MODE === 'true' ? 3_000 : 15_000;

// Connected player: max time to place before auto-skip (full turn clock)
// Longer in TEST_MODE so Playwright can complete place flows before auto-skip
const TURN_PLACE_TIMEOUT_MS =
  process.env.TEST_MODE === 'true' ? 25_000 : DEFAULT_TURN_PLACE_TIMEOUT_MS;

// roomCode → place-phase turn timer (listen + place)
const placeTurnTimers = new Map<string, ReturnType<typeof setTimeout>>();

// playerId → pending disconnect-skip timer (so it can be cancelled on reconnect)
const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

// ---------------------------------------------------------------------------
// HTTP routes — API endpoints must be registered before the SPA catch-all
// ---------------------------------------------------------------------------

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', rooms: store.getAll().length });
});

app.get('/rooms', (_req, res) => {
  res.json(store.getSummaries());
});

// Lets a page opened via localhost build an invite link that works on other devices
app.get('/api/lan-address', async (_req, res) => {
  const address = process.env.NODE_ENV === 'production' ? null : await findLanAddress();
  res.json({ address } satisfies LanAddressResponse);
});

app.get('/api/spotify/tracks/:trackId/embed-preview', async (req, res) => {
  const { trackId } = req.params;
  if (!isValidSpotifyTrackId(trackId)) {
    res.status(400).json({ error: 'Invalid Spotify track ID' });
    return;
  }
  try {
    const streamUrl = await fetchEmbedPreviewUrl(trackId);
    res.json({ streamUrl } satisfies { streamUrl: string | null });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to resolve embed preview';
    res.status(502).json({ error: message });
  }
});

// Serve built React client if available, otherwise redirect to Vite dev server
function resolveClientDist(): string | null {
  const candidates = [
    join(__dirname, '../../client/dist'), // tsx dev (server/src)
    join(__dirname, '../../../../client/dist'), // compiled (server/dist/server/src)
    join(process.cwd(), 'client/dist'),
  ];
  for (const dir of candidates) {
    if (existsSync(join(dir, 'index.html'))) return dir;
  }
  return null;
}

const clientDist = resolveClientDist();
if (clientDist) {
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => res.sendFile(join(clientDist, 'index.html')));
} else {
  const devUrl = process.env.CLIENT_URL || 'http://localhost:5173';
  app.get('/', (_req, res) => res.redirect(devUrl));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clearChallengeTimer(roomCode: string): void {
  const t = challengeTimers.get(roomCode);
  if (t !== undefined) { clearTimeout(t); challengeTimers.delete(roomCode); }
}

function clearFlipAdvanceTimer(roomCode: string): void {
  const t = flipAdvanceTimers.get(roomCode);
  if (t !== undefined) { clearTimeout(t); flipAdvanceTimers.delete(roomCode); }
}

function clearPlaceTurnTimer(roomCode: string): void {
  const t = placeTurnTimers.get(roomCode);
  if (t !== undefined) { clearTimeout(t); placeTurnTimers.delete(roomCode); }
}

function clearDisconnectTimer(turnId: string): void {
  const t = disconnectTimers.get(turnId);
  if (t !== undefined) { clearTimeout(t); disconnectTimers.delete(turnId); }
}

function purgeRoomRuntime(roomCode: string): void {
  clearPlaceTurnTimer(roomCode);
  clearChallengeTimer(roomCode);
  clearFlipAdvanceTimer(roomCode);
  pendingCards.delete(roomCode);
  pendingChallenges.delete(roomCode);
  liveDecks.delete(roomCode);
  previewedCards.delete(roomCode);
  correctedYears.delete(roomCode);
  const pendingDelete = pendingDeletes.get(roomCode);
  if (pendingDelete !== undefined) {
    clearTimeout(pendingDelete);
    pendingDeletes.delete(roomCode);
  }
}

function withCorrectedYears(roomCode: string, cards: Card[]): Card[] {
  const years = correctedYears.get(roomCode);
  return years ? applyReleaseYears(cards, years) : cards;
}

function scheduleEmptyRoomDeletion(roomCode: string): void {
  const existing = pendingDeletes.get(roomCode);
  if (existing !== undefined) clearTimeout(existing);

  const t = setTimeout(() => {
    pendingDeletes.delete(roomCode);
    const cur = store.get(roomCode);
    if (!cur || !engine.allParticipantsOffline(cur)) return;
    purgeRoomRuntime(roomCode);
    store.delete(roomCode);
    console.log(`[room] deleted ${roomCode} (all participants offline)`);
  }, EMPTY_ROOM_TTL_MS);
  pendingDeletes.set(roomCode, t);
}

function autoSkipActiveTurn(
  roomCode: string,
  playerId: string,
  reason: 'disconnect' | 'timeout',
): void {
  const cur = store.get(roomCode);
  if (!cur?.activeRound) return;
  if (cur.activeRound.turnOrder[cur.activeRound.turnIndex] !== playerId) return;
  // No current turn: the turn never started because this player was offline
  const phase = cur.activeRound.currentTurn?.phase;
  if (phase && phase !== 'place') return;

  clearPlaceTurnTimer(roomCode);
  clearChallengeTimer(roomCode);
  clearDisconnectTimer(playerId);
  pendingCards.delete(roomCode);
  pendingChallenges.delete(roomCode);

  const withMissed = engine.incrementMissedTurns(
    gameLog.logAutoSkip(cur, playerId, reason),
    playerId,
  );
  const missed = withMissed.players[playerId]?.missedTurns ?? 0;

  io.to(roomCode).emit('turn:auto-skipped', { playerId, reason });

  if (missed >= 2) {
    const removed = engine.removeFromTurnOrder(withMissed, playerId);
    store.set(removed);
    io.to(roomCode).emit('room:updated', removed);
  } else {
    const advanced = engine.advanceTurn(withMissed);
    store.set(advanced);
    io.to(roomCode).emit('room:updated', advanced);
  }
  startTurn(roomCode);
}

function schedulePlaceTurnTimeout(roomCode: string, playerId: string): void {
  clearPlaceTurnTimer(roomCode);
  const timer = setTimeout(() => {
    placeTurnTimers.delete(roomCode);
    autoSkipActiveTurn(roomCode, playerId, 'timeout');
  }, TURN_PLACE_TIMEOUT_MS);
  placeTurnTimers.set(roomCode, timer);
}

function scheduleDisconnectSkip(roomCode: string, playerId: string): void {
  clearDisconnectTimer(playerId);

  const timer = setTimeout(() => {
    disconnectTimers.delete(playerId);
    autoSkipActiveTurn(roomCode, playerId, 'disconnect');
  }, TURN_TIMEOUT_MS);

  disconnectTimers.set(playerId, timer);
}

async function resolveTurnStreamUrl(card: {
  trackId: string;
  previewUrl: string;
  streamUrl?: string | null;
}): Promise<string | null> {
  if (card.streamUrl) return card.streamUrl;
  if (!isSpotifyTrackPageUrl(card.previewUrl)) return card.previewUrl;
  if (process.env.TEST_MODE === 'true') return null;
  try {
    return await fetchEmbedPreviewUrl(card.trackId);
  } catch (err) {
    console.warn(`[Spotify] embed preview failed for ${card.trackId}:`, err);
    return null;
  }
}

type TurnStartedPayload = Parameters<ServerToClientEvents['turn:started']>[0];

function buildTurnStartedPayload(
  room: Room,
  activeId: string,
  hidden: CardHidden,
  streamUrl: string | null,
  turnEndsAt: number,
  playAt: number,
): TurnStartedPayload {
  return {
    activePlayerId: activeId,
    card: hidden,
    previewUrl: hidden.previewUrl,
    streamUrl,
    playAt,
    timelineLength: engine.timelineLength(room, activeId),
    turnEndsAt,
  };
}

/** Catch up joiners / reconnects who missed the room-wide turn:started broadcast. */
async function emitTurnSnapshot(
  socket: Socket<ClientToServerEvents, ServerToClientEvents>,
  room: Room,
): Promise<void> {
  const ar = room.activeRound;
  if (room.status !== 'round_active' || !ar?.currentCard || !ar.currentTurn) return;

  if (!pendingCards.get(room.code)) return;

  const activeId = ar.currentTurn.activeId;
  const streamUrl = await resolveTurnStreamUrl(ar.currentCard);
  const inPlacePhase = ar.currentTurn.phase === 'place';

  socket.emit(
    'turn:started',
    buildTurnStartedPayload(
      room,
      activeId,
      ar.currentCard,
      streamUrl,
      Date.now() + TURN_PLACE_TIMEOUT_MS,
      inPlacePhase ? Date.now() + 600 : 0,
    ),
  );
}

async function startTurn(roomCode: string): Promise<void> {
  const room = store.get(roomCode);
  if (!room?.activeRound) return;

  const deck = liveDecks.get(roomCode) ?? [];
  if (deck.length === 0) return;

  const activeId = room.activeRound.turnOrder[room.activeRound.turnIndex];

  // If player bought last turn, auto-skip their turn now
  if (room.activeRound.pendingSkips?.includes(activeId)) {
    const withoutSkip: Room = {
      ...room,
      activeRound: {
        ...room.activeRound,
        pendingSkips: room.activeRound.pendingSkips.filter(id => id !== activeId),
      },
    };
    const advanced = engine.advanceTurn(withoutSkip);
    store.set(advanced);
    io.to(roomCode).emit('turn:auto-skipped', { playerId: activeId, reason: 'buy' });
    io.to(roomCode).emit('room:updated', advanced);
    await startTurn(roomCode);
    return;
  }

  // If active player is disconnected, schedule auto-skip
  if (!engine.isTurnTakerConnected(room, activeId)) {
    scheduleDisconnectSkip(roomCode, activeId);
    return;
  }

  const { card, hidden: baseHidden, remaining } = engine.drawCard(deck);
  const streamUrl = await resolveTurnStreamUrl(card);
  const hidden = { ...baseHidden, streamUrl };

  // Players may have joined or left while the stream URL was being resolved
  const latest = store.get(roomCode);
  if (!latest?.activeRound || latest.status !== 'round_active') return;

  liveDecks.set(roomCode, remaining);
  pendingCards.set(roomCode, card);
  pendingChallenges.set(roomCode, []);

  const updatedRoom = {
    ...latest,
    activeRound: {
      ...latest.activeRound,
      deckRemaining: remaining.length,
      currentCard: hidden,
      currentTurn: {
        activeId,
        phase: 'place' as const,
        challenges: [],
      },
    },
  };
  store.set(updatedRoom);

  const turnEndsAt = Date.now() + TURN_PLACE_TIMEOUT_MS;
  schedulePlaceTurnTimeout(roomCode, activeId);
  if (!engine.isTurnTakerConnected(updatedRoom, activeId)) scheduleDisconnectSkip(roomCode, activeId);

  io.to(roomCode).emit(
    'turn:started',
    buildTurnStartedPayload(updatedRoom, activeId, hidden, streamUrl, turnEndsAt, Date.now() + 600),
  );
}

function resolveAndAdvance(roomCode: string): void {
  clearPlaceTurnTimer(roomCode);
  clearChallengeTimer(roomCode);

  const room = store.get(roomCode);
  const card = pendingCards.get(roomCode);
  if (!room?.activeRound?.currentTurn || !card) return;

  const activePlayerId = room.activeRound.currentTurn.activeId;
  const placedPosition = room.activeRound.currentTurn.placedPosition ?? 0;

  // Inject challenges into currentTurn before resolving
  const roomWithChallenges = {
    ...room,
    activeRound: {
      ...room.activeRound,
      currentTurn: {
        ...room.activeRound.currentTurn,
        challenges: pendingChallenges.get(roomCode) ?? [],
      },
    },
  };

  const { room: flippedRoom, correct, winnerId } = engine.resolveFlip(roomWithChallenges, card);
  pendingCards.delete(roomCode);
  pendingChallenges.delete(roomCode);

  const challenges = roomWithChallenges.activeRound?.currentTurn?.challenges ?? [];
  const challengeResults = challenges.map((c) => ({
    challengerId: c.challengerId,
    outcome: engine.challengeOutcome(roomWithChallenges.activeRound.config, correct),
  }));

  const flippedWithLog = gameLog.logFlipResolution(
    flippedRoom,
    activePlayerId,
    card,
    correct,
    challengeResults,
  );

  const entityId = engine.activeEntityId(flippedWithLog, activePlayerId);
  const updatedTimeline = flippedWithLog.activeRound?.timelines[entityId]
    ?? { ownerId: entityId, cards: [] };
  const tokensUpdated = flippedWithLog.activeRound?.tokens ?? {};
  const timelines = flippedWithLog.activeRound?.timelines ?? {};

  io.to(roomCode).emit('turn:flipped', {
    card,
    correct,
    activePlayerId,
    placedPosition,
    updatedTimeline,
    timelines,
    tokensUpdated,
    challengeResults,
  });

  const roundOver = winnerId !== undefined || flippedWithLog.status === 'round_ended';

  // The round stays active during the reveal, so everyone sees the last card before the win screen
  store.set({ ...flippedWithLog, status: 'round_active' });
  clearFlipAdvanceTimer(roomCode);
  const timer = setTimeout(() => {
    flipAdvanceTimers.delete(roomCode);
    const current = store.get(roomCode);
    if (!current?.activeRound || current.status !== 'round_active') return;

    if (roundOver) {
      const summary = engine.buildRoundSummary(current, winnerId ?? null);
      const finalRoom: Room = {
        ...current,
        status: 'round_ended',
        roundHistory: [...current.roundHistory, summary],
      };
      store.set(finalRoom);
      io.to(roomCode).emit('room:updated', finalRoom);
      io.to(roomCode).emit('round:ended', { winnerId: winnerId ?? null, summary });
      return;
    }

    const advancedRoom = engine.advanceTurn(current);
    store.set(advancedRoom);
    io.to(roomCode).emit('room:updated', advancedRoom);
    void startTurn(roomCode);
  }, FLIP_REVEAL_DISPLAY_MS);
  flipAdvanceTimers.set(roomCode, timer);
}

// ---------------------------------------------------------------------------
// Socket.io
// ---------------------------------------------------------------------------

io.on('connection', (socket) => {
  const auth = socket.handshake.auth as SocketAuth;
  const sessionId = auth.sessionId;
  const displayName = (auth.displayName ?? '').trim() || 'Anonym';

  console.log(`Client connected: ${socket.id} (session: ${sessionId}, name: ${displayName})`);

  // ------------------------------------------------------------------
  // room:create
  // ------------------------------------------------------------------
  socket.on('room:create', (data) => {
    try {
      const room = engine.createRoom(sessionId, displayName, data.topic);
      store.set(room);
      socket.join(room.code);
      socketSession.set(socket.id, { sessionId, roomCode: room.code });

      socket.emit('room:created', { roomCode: room.code, room });
      io.to(room.code).emit('room:updated', room);
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Raum konnte nicht erstellt werden');
    }
  });

  // ------------------------------------------------------------------
  // room:join
  // ------------------------------------------------------------------
  socket.on('room:join', (data) => {
    try {
      const existing = store.get(data.roomCode.toUpperCase());
      if (!existing) { socket.emit('error', 'Raum nicht gefunden'); return; }

      let updatedRoom: Room;
      if (existing.players[sessionId] && existing.status === 'round_active') {
        // Player reconnecting mid-game — just mark them connected again
        updatedRoom = engine.markReconnected(existing, sessionId);
      } else {
        updatedRoom = engine.addPlayer(existing, sessionId, displayName);
      }
      store.set(updatedRoom);
      socket.join(updatedRoom.code);
      socketSession.set(socket.id, { sessionId, roomCode: updatedRoom.code });

      // Cancel any pending deletion for this room
      const pendingDelete = pendingDeletes.get(updatedRoom.code);
      if (pendingDelete) { clearTimeout(pendingDelete); pendingDeletes.delete(updatedRoom.code); }

      // The current turn may be on hold because this player (or their team) was offline
      const round = updatedRoom.activeRound;
      const turnId = round?.turnOrder[round.turnIndex];
      const resumeTurn =
        updatedRoom.status === 'round_active' &&
        turnId !== undefined &&
        !round?.currentTurn &&
        disconnectTimers.has(turnId) &&
        engine.isTurnTakerConnected(updatedRoom, turnId);
      if (resumeTurn) clearDisconnectTimer(turnId);
      clearDisconnectTimer(sessionId);

      socket.emit('room:joined', { roomCode: updatedRoom.code, room: updatedRoom });
      io.to(updatedRoom.code).emit('room:updated', updatedRoom);
      if (resumeTurn) void startTurn(updatedRoom.code);
      else void emitTurnSnapshot(socket, updatedRoom);
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Beitritt zum Raum fehlgeschlagen');
    }
  });

  // ------------------------------------------------------------------
  // round:start
  // ------------------------------------------------------------------
  socket.on('round:start', async (data) => {
    const session = socketSession.get(socket.id);
    if (!session) return;

    const room = store.get(session.roomCode);
    if (!room) { socket.emit('error', 'Raum nicht gefunden'); return; }
    if (room.ownerId !== sessionId) { socket.emit('error', 'Nur der Host kann die Runde starten'); return; }
    if (room.status !== 'lobby' && room.status !== 'round_ended') {
      socket.emit('error', 'Es läuft bereits eine Runde'); return;
    }

    try {
      const cardsToWin = Number.isSafeInteger(data.cardsToWin)
        ? Math.max(CARDS_TO_WIN_MIN, data.cardsToWin as number)
        : CARDS_TO_WIN_DEFAULT;
      const config: RoundConfig = {
        playlistLabel: data.playlistLabel,
        mode: data.mode,
        cardsToWin,
        tokensEnabled: data.tokensEnabled ?? true,
        ownerSpectates: data.ownerSpectates === true,
        challengePenalty: data.challengePenalty === true,
      };

      // Roughly every second card is placed wrong and discarded
      const wantedTracks = Object.keys(room.players).length * cardsToWin * 2;
      const fetched = data.playlistLabel
        ? await spotify.getTracksForLabel(data.playlistLabel, wantedTracks)
        : await spotify.getRandomTracks(Math.min(MAX_RANDOM_TRACKS, Math.max(50, wantedTracks)));
      const cards = withCorrectedYears(session.roomCode, fetched);

      // Players may have joined or left while the songs were loading
      const current = store.get(session.roomCode);
      if (!current) { socket.emit('error', 'Raum nicht gefunden'); return; }
      if (current.status !== 'lobby' && current.status !== 'round_ended') {
        socket.emit('error', 'Es läuft bereits eine Runde'); return;
      }

      if (cards.length < Object.keys(current.players).length + 5) {
        socket.emit('error', 'Zu wenige Songs, um zu starten'); return;
      }

      const { room: initedRoom, deck } = engine.initRound(current, config, cards);
      const reachable = engine.maxReachableCards(initedRoom, deck);
      if (reachable < cardsToWin) {
        socket.emit(
          'error',
          `Mit ${cards.length} Songs sind höchstens ${reachable} Karten zum Sieg möglich. Wähle weniger Karten oder eine längere Playlist.`,
        );
        return;
      }
      const initedWithLog = gameLog.logRoundStarted(initedRoom);
      liveDecks.set(session.roomCode, deck);
      store.set(initedWithLog);

      io.to(session.roomCode).emit('round:started', { room: initedWithLog });
      io.to(session.roomCode).emit('room:updated', initedWithLog);

      await startTurn(session.roomCode);
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Runde konnte nicht gestartet werden');
    }
  });

  // ------------------------------------------------------------------
  // playlist:preview
  // ------------------------------------------------------------------
  socket.on('playlist:preview', async (data) => {
    const session = socketSession.get(socket.id);
    if (!session) return;

    const room = store.get(session.roomCode);
    if (!room) { socket.emit('error', 'Raum nicht gefunden'); return; }
    if (room.ownerId !== sessionId) { socket.emit('error', 'Nur der Host kann die Song-Vorschau öffnen'); return; }

    try {
      const cards = withCorrectedYears(
        session.roomCode,
        await spotify.getTracksForLabel(data.playlistLabel),
      );
      if (store.get(session.roomCode)) previewedCards.set(session.roomCode, cards);
      socket.emit('playlist:previewed', { cards });
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Songs für die Vorschau konnten nicht geladen werden');
    }
  });

  // ------------------------------------------------------------------
  // playlist:import-years
  // ------------------------------------------------------------------
  socket.on('playlist:import-years', (data) => {
    const session = socketSession.get(socket.id);
    if (!session) return;

    const room = store.get(session.roomCode);
    if (!room) { socket.emit('error', 'Raum nicht gefunden'); return; }
    if (room.ownerId !== sessionId) { socket.emit('error', 'Nur der Host kann Erscheinungsjahre ändern'); return; }

    const previewed = previewedCards.get(session.roomCode);
    if (!previewed) { socket.emit('error', 'Öffne zuerst die Vorschau einer Playlist, bevor du Erscheinungsjahre hochlädst'); return; }

    try {
      const { cards, years, result } = importReleaseYears(previewed, data.csv);
      previewedCards.set(session.roomCode, cards);
      correctedYears.set(
        session.roomCode,
        new Map([...(correctedYears.get(session.roomCode) ?? []), ...years]),
      );
      socket.emit('playlist:years-imported', { cards, result });
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Die CSV-Datei konnte nicht gelesen werden');
    }
  });

  // ------------------------------------------------------------------
  // turn:place
  // ------------------------------------------------------------------
  socket.on('turn:place', (data) => {
    const session = socketSession.get(socket.id);
    if (!session) return;

    const room = store.get(session.roomCode);
    if (!room?.activeRound) return;

    if (!engine.isActiveParticipant(room, sessionId)) { socket.emit('error', 'Du bist nicht dran'); return; }

    try {
      clearPlaceTurnTimer(session.roomCode);
      const challengeEndsAt = Date.now() + CHALLENGE_WINDOW_MS;
      const placedRoom = engine.applyPlacement(room, sessionId, data.position, CHALLENGE_WINDOW_MS);
      const placedWithLog = gameLog.logPlacement(placedRoom, sessionId);
      store.set(placedWithLog);

      io.to(session.roomCode).emit('turn:placed', {
        position: data.position,
        activePlayerId: sessionId,
        challengeEndsAt,
      });
      io.to(session.roomCode).emit('room:updated', placedWithLog);

      clearChallengeTimer(session.roomCode);
      const roomCode = session.roomCode;
      const timer = setTimeout(() => resolveAndAdvance(roomCode), CHALLENGE_WINDOW_MS);
      challengeTimers.set(roomCode, timer);
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Karte konnte nicht gelegt werden');
    }
  });

  // ------------------------------------------------------------------
  // turn:challenge
  // ------------------------------------------------------------------
  socket.on('turn:challenge', () => {
    const session = socketSession.get(socket.id);
    if (!session) return;

    const room = store.get(session.roomCode);
    if (!room?.activeRound?.currentTurn) return;

    const { currentTurn } = room.activeRound;
    if (currentTurn.phase !== 'challenge') { socket.emit('error', 'Anzweifeln ist gerade nicht möglich'); return; }
    if (room.players[sessionId]?.isSpectator) {
      socket.emit('error', 'Zuschauer können nicht anzweifeln');
      return;
    }
    if (engine.isActiveParticipant(room, sessionId)) { socket.emit('error', 'Du kannst deine eigene Karte nicht anzweifeln'); return; }

    const challenges = pendingChallenges.get(session.roomCode) ?? [];
    if (challenges.some((c) => c.challengerId === sessionId)) {
      socket.emit('error', 'Du hast schon angezweifelt!');
      return;
    }
    challenges.push({ challengerId: sessionId });
    pendingChallenges.set(session.roomCode, challenges);

    const withLog = gameLog.logChallenge(room, sessionId);
    store.set(withLog);
    io.to(session.roomCode).emit('turn:challenged', { challengerId: sessionId });
    io.to(session.roomCode).emit('room:updated', withLog);
  });

  // ------------------------------------------------------------------
  // turn:skip
  // ------------------------------------------------------------------
  socket.on('turn:skip', () => {
    const session = socketSession.get(socket.id);
    if (!session) return;

    const room = store.get(session.roomCode);
    if (!room?.activeRound) return;

    if (!engine.isActiveParticipant(room, sessionId)) { socket.emit('error', 'Du bist nicht dran'); return; }

    try {
      clearPlaceTurnTimer(session.roomCode);
      clearChallengeTimer(session.roomCode);
      const skippedRoom = engine.applySkip(room, sessionId);
      const skippedWithLog = gameLog.logSkip(skippedRoom, sessionId);
      pendingCards.delete(session.roomCode);
      store.set(skippedWithLog);
      io.to(session.roomCode).emit('room:updated', skippedWithLog);
      startTurn(session.roomCode);
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Überspringen fehlgeschlagen');
    }
  });

  // ------------------------------------------------------------------
  // turn:name
  // ------------------------------------------------------------------
  socket.on('turn:name', (data) => {
    const session = socketSession.get(socket.id);
    if (!session) return;

    const room = store.get(session.roomCode);
    if (!room?.activeRound) return;

    const card = pendingCards.get(session.roomCode);
    if (!card) return;

    const norm = (s: string) => s.toLowerCase().trim();
    const titleArtistMatch = norm(data.title) === norm(card.title) && norm(data.artist) === norm(card.artist);
    const mode = room.activeRound.config.mode;

    // Expert requires exact year too
    const yearMatch = mode !== 'expert' || data.year === card.releaseYear;
    const correct = titleArtistMatch && yearMatch;

    if (correct) {
      if (mode === 'pro' || mode === 'expert') {
        // Mark current turn as named (no token bonus in these modes)
        if (room.activeRound.currentTurn) {
          const updatedRoom = {
            ...room,
            activeRound: {
              ...room.activeRound,
              currentTurn: { ...room.activeRound.currentTurn, named: true },
            },
          };
          store.set(updatedRoom);
          io.to(session.roomCode).emit('room:updated', updatedRoom);
        }
      } else {
        // Original/Cooperative: naming bonus (+1 token)
        const updatedRoom = engine.applyNamingBonus(room, sessionId);
        store.set(updatedRoom);
        const tokensUpdated = updatedRoom.activeRound?.tokens ?? {};
        io.to(session.roomCode).emit('turn:named', { playerId: sessionId, tokensUpdated });
        io.to(session.roomCode).emit('room:updated', updatedRoom);
      }
    }
  });

  // ------------------------------------------------------------------
  // turn:buy
  // ------------------------------------------------------------------
  socket.on('turn:buy', () => {
    const session = socketSession.get(socket.id);
    if (!session) return;

    const room = store.get(session.roomCode);
    if (!room?.activeRound) return;

    if (!engine.isActiveParticipant(room, sessionId)) { socket.emit('error', 'Du bist nicht dran'); return; }

    try {
      const updatedRoom = engine.applyBuy(room, sessionId);
      store.set(updatedRoom);
      const tokensUpdated = updatedRoom.activeRound?.tokens ?? {};
      io.to(session.roomCode).emit('turn:bought', { playerId: sessionId, tokensUpdated });
      io.to(session.roomCode).emit('room:updated', updatedRoom);
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Kaufen fehlgeschlagen');
    }
  });

  // ------------------------------------------------------------------
  // team:create
  // ------------------------------------------------------------------
  socket.on('team:create', (data) => {
    const session = socketSession.get(socket.id);
    if (!session) return;
    const room = store.get(session.roomCode);
    if (!room) return;
    try {
      const teamId = randomUUID().slice(0, 8);
      const updatedRoom = engine.createTeam(room, teamId, data.name, sessionId);
      store.set(updatedRoom);
      io.to(session.roomCode).emit('room:updated', updatedRoom);
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Team konnte nicht erstellt werden');
    }
  });

  // ------------------------------------------------------------------
  // team:join
  // ------------------------------------------------------------------
  socket.on('team:join', (data) => {
    const session = socketSession.get(socket.id);
    if (!session) return;
    const room = store.get(session.roomCode);
    if (!room) return;
    try {
      const updatedRoom = engine.joinTeam(room, data.teamId, sessionId);
      store.set(updatedRoom);
      io.to(session.roomCode).emit('room:updated', updatedRoom);
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Beitritt zum Team fehlgeschlagen');
    }
  });

  // ------------------------------------------------------------------
  // team:leave
  // ------------------------------------------------------------------
  socket.on('team:leave', () => {
    const session = socketSession.get(socket.id);
    if (!session) return;
    const room = store.get(session.roomCode);
    if (!room) return;
    try {
      const updatedRoom = engine.leaveTeam(room, sessionId);
      store.set(updatedRoom);
      io.to(session.roomCode).emit('room:updated', updatedRoom);
    } catch (err) {
      socket.emit('error', err instanceof Error ? err.message : 'Team konnte nicht verlassen werden');
    }
  });

  // ------------------------------------------------------------------
  // room:end
  // ------------------------------------------------------------------
  socket.on('room:end', () => {
    const session = socketSession.get(socket.id);
    if (!session) return;
    const room = store.get(session.roomCode);
    if (!room) return;
    if (room.ownerId !== sessionId) { socket.emit('error', 'Nur der Host kann das Spiel beenden'); return; }
    const endedRoom = engine.endGame(room);
    store.set(endedRoom);
    io.to(session.roomCode).emit('room:updated', endedRoom);
  });

  // ------------------------------------------------------------------
  // disconnect
  // ------------------------------------------------------------------
  socket.on('disconnect', () => {
    console.log(`Client disconnected: ${socket.id} (session: ${sessionId})`);

    const session = socketSession.get(socket.id);
    socketSession.delete(socket.id);
    if (!session) return;

    // A phone that reconnected already has a new socket when the old one times out
    const reconnected = [...socketSession.values()].some(
      (s) => s.sessionId === sessionId && s.roomCode === session.roomCode,
    );
    if (reconnected) return;

    const room = store.get(session.roomCode);
    if (!room) return;

    const updatedRoom = engine.markDisconnected(room, sessionId);
    store.set(updatedRoom);
    io.to(session.roomCode).emit('room:updated', updatedRoom);

    if (engine.allParticipantsOffline(updatedRoom)) {
      scheduleEmptyRoomDeletion(session.roomCode);
    } else {
      // Auto-skip only while they must listen and place — not during the challenge window
      const currentTurn = updatedRoom.activeRound?.currentTurn;
      if (
        updatedRoom.status === 'round_active' &&
        updatedRoom.activeRound?.turnOrder[updatedRoom.activeRound.turnIndex] === sessionId &&
        currentTurn?.phase === 'place'
      ) {
        scheduleDisconnectSkip(session.roomCode, sessionId);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Start server
// ---------------------------------------------------------------------------

const PORT = parseInt(process.env.PORT || '3000', 10);
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Hitster Online server running on port ${PORT}`);
});
