import { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import {
  CARDS_TO_WIN_DEFAULT,
  CARDS_TO_WIN_MIN,
  CHALLENGE_WINDOW_MS,
  FLIP_REVEAL_DISPLAY_MS,
} from '../../../shared/constants';
import type { Room, Card, CardHidden, ChallengeResult, GameMode, Player, Team, YearImportResult } from '../../../shared/types';
import InviteModal from './InviteModal';
import TrackPreviewModal from './TrackPreviewModal';
import { PlaylistAutocomplete } from './PlaylistAutocomplete';
import { TimelineView } from './TimelineView';
import { renderGameLog } from '../game/gameLog';
import { fetchEmbedPreviewStream, turnPlayableStream } from '../spotify';

// ── Helpers ──────────────────────────────────────────────────────────────────

const AVATAR_COLORS = [
  '#4ade80', '#a78bfa', '#fbbf24', '#f87171',
  '#60a5fa', '#fb923c', '#c084fc', '#34d399', '#f472b6',
];

function avatarColor(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
}

/** Timeline/token key for the player whose turn it is. */
function activeEntityIdFromRoom(room: Room, activePlayerId: string): string {
  if (room.activeRound?.config.mode === 'cooperative') return 'cooperative';
  if (room.useTeams) {
    const teamEntry = Object.entries(room.teams).find(([, t]) =>
      t.playerIds.includes(activePlayerId),
    );
    return teamEntry?.[0] ?? activePlayerId;
  }
  return activePlayerId;
}

function sortPlayersMeFirst(players: Player[], sessionId: string): Player[] {
  return [...players].sort((a, b) => {
    if (a.id === sessionId) return -1;
    if (b.id === sessionId) return 1;
    return a.displayName.localeCompare(b.displayName);
  });
}

function sortTeamsMeFirst(teams: Team[], sessionId: string): Team[] {
  return [...teams].sort((a, b) => {
    const aMe = a.playerIds.includes(sessionId);
    const bMe = b.playerIds.includes(sessionId);
    if (aMe && !bMe) return -1;
    if (!aMe && bMe) return 1;
    return a.name.localeCompare(b.name);
  });
}

function activePlayerDisplayName(room: Room, activePlayerId: string | null): string {
  if (!activePlayerId) return '...';
  if (room.players[activePlayerId]) return room.players[activePlayerId].displayName;
  if (room.teams[activePlayerId]) return room.teams[activePlayerId].name;
  return '...';
}

function HitsterLogo() {
  return (
    <div className="logo">
      HITSTER
      <span className="cursor-blink" aria-hidden />
    </div>
  );
}

// ── PlayerList ────────────────────────────────────────────────────────────────

interface PlayerListProps {
  room: Room;
  activePlayerId: string | null;
  activeTurnLabel: string;
  isMyTurn: boolean;
  sessionId: string;
}

function PlayerList({
  room,
  activePlayerId,
  activeTurnLabel,
  isMyTurn,
  sessionId,
}: PlayerListProps) {
  const players = Object.values(room.players).filter((p) => !p.isSpectator);
  const round = room.activeRound;

  const renderPlayer = (p: typeof players[number]) => {
    const pTeamId = Object.entries(room.teams).find(([, t]) => t.playerIds.includes(p.id))?.[0];
    const isActive = round?.config.mode === 'cooperative'
      ? false
      : room.useTeams && pTeamId
        ? activePlayerId === pTeamId
        : p.id === activePlayerId;
    const isMe = p.id === sessionId;
    const entityKey = round?.config.mode === 'cooperative' ? 'cooperative'
      : (room.useTeams && pTeamId ? pTeamId : p.id);
    const timeline = round?.timelines[entityKey];
    const cardCount = timeline?.cards.length ?? 0;
    const tokens = round?.tokens[entityKey] ?? 0;

    return (
      <div
        key={p.id}
        className={`player-item${isMe ? ' is-me pinned' : ''}${isActive ? ' active-player' : ''}${!p.isConnected ? ' disconnected' : ''}`}
      >
        <div className="player-avatar">
          {p.displayName[0]?.toUpperCase() ?? '?'}
        </div>
        <div className="player-info">
          <div className="player-name">
            {isMe ? 'Du' : p.displayName}
            {isActive && <span className="player-turn-badge">DRAN</span>}
            {!p.isConnected && (
              <span className="player-disconnected-badge">⚡ offline</span>
            )}
          </div>
          <div className="player-score">{cardCount} {cardCount === 1 ? 'Karte' : 'Karten'}</div>
          <div className="player-token-dots">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className={`token-dot${i >= tokens ? ' empty' : ''}`} />
            ))}
          </div>
        </div>
      </div>
    );
  };

  const teams = sortTeamsMeFirst(Object.values(room.teams), sessionId);
  const hasTeams = room.useTeams && teams.length > 0;
  const sortedPlayers = sortPlayersMeFirst(players, sessionId);

  return (
    <div className="side-panel">
      {round && activePlayerId && (
        <div
          className={`sidebar-turn-status${isMyTurn ? ' sidebar-turn-status--you' : ''}`}
          data-testid="sidebar-turn-status"
        >
          <div className="sidebar-turn-status-main">
            <div className="sidebar-turn-who">
              {isMyTurn ? 'Du bist dran' : `${activeTurnLabel} ist dran`}
            </div>
          </div>
        </div>
      )}

      <div className="panel-title">Spieler</div>

      {hasTeams ? (
        <>
          {teams.map(team => {
            const teamPlayers = sortPlayersMeFirst(
              players.filter(p => team.playerIds.includes(p.id)),
              sessionId,
            );
            return (
              <div key={team.id}>
                <div className="player-team-header">{team.name}</div>
                {teamPlayers.map(p => renderPlayer(p))}
              </div>
            );
          })}
          {(() => {
            const unteamedPlayers = sortPlayersMeFirst(
              players.filter(p => !teams.some(t => t.playerIds.includes(p.id))),
              sessionId,
            );
            return unteamedPlayers.length > 0 ? (
              <div>
                <div className="player-team-header">Ohne Team</div>
                {unteamedPlayers.map(p => renderPlayer(p))}
              </div>
            ) : null;
          })()}
        </>
      ) : (
        sortedPlayers.map(p => renderPlayer(p))
      )}

      {round && (
        <div className="round-info">
          <div className="panel-title">Runde</div>
          <div className="round-info-row">
            Modus: <span className="round-info-val">{modeLabel(round.config.mode)}</span><br />
            Stapel: <span className="round-info-val" style={{
              color: round.deckRemaining <= 3 ? '#ef4444' : round.deckRemaining <= 10 ? '#fbbf24' : undefined
            }}>{round.deckRemaining} übrig</span><br />
            Ziel: <span className="round-info-val-green">{round.config.cardsToWin} {round.config.cardsToWin === 1 ? 'Karte' : 'Karten'}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ── AudioPlayer ───────────────────────────────────────────────────────────────

type PlaybackStatus = 'idle' | 'resolving' | 'playing' | 'unavailable';

interface AudioPlayerProps {
  previewUrl: string | null;
  streamUrl: string | null;
  playAt: number | null;
  currentCard: CardHidden | null;
  revealedCard: Card | null;
  isFlipped: boolean;
  isActivePlayer: boolean;
}

function AudioPlayer({
  previewUrl,
  streamUrl,
  playAt,
  currentCard,
  revealedCard,
  isFlipped,
  isActivePlayer,
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const waveformRef = useRef<HTMLDivElement>(null);
  const waveIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [timeLeft, setTimeLeft] = useState(30);
  const [progress, setProgress] = useState(0);
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('idle');

  // Waveform animation
  useEffect(() => {
    if (!waveformRef.current) return;
    waveformRef.current.innerHTML = '';
    const bars: HTMLDivElement[] = [];
    for (let i = 0; i < 60; i++) {
      const bar = document.createElement('div');
      bar.className = 'waveform-bar';
      bar.style.height = `${Math.random() * 28 + 4}px`;
      waveformRef.current.appendChild(bar);
      bars.push(bar);
    }

    waveIntervalRef.current = setInterval(() => {
      bars.forEach(b => {
        b.style.height = `${Math.random() * 28 + 4}px`;
      });
    }, 150);

    return () => {
      if (waveIntervalRef.current) clearInterval(waveIntervalRef.current);
    };
  }, []);

  // Resolve MP3 (API streamUrl or embed HTML) and schedule synced playback at playAt
  useEffect(() => {
    if (!previewUrl || !playAt || !currentCard) {
      setPlaybackStatus('idle');
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;

    let cancelled = false;
    let playTimer: ReturnType<typeof setTimeout> | null = null;

    const startProgress = () => {
      setTimeLeft(30);
      setProgress(0);
      let elapsed = 0;
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = setInterval(() => {
        elapsed += 0.1;
        const pct = Math.min((elapsed / 30) * 100, 100);
        setProgress(pct);
        setTimeLeft(Math.max(30 - elapsed, 0));
        if (elapsed >= 30 && progressIntervalRef.current) {
          clearInterval(progressIntervalRef.current);
        }
      }, 100);
    };

    const schedulePlay = (url: string) => {
      if (cancelled) return;
      audio.src = url;
      audio.load();
      setPlaybackStatus('playing');
      const delay = Math.max(0, playAt - Date.now());
      playTimer = setTimeout(() => {
        void audio.play().catch(() => {
          if (!cancelled) setPlaybackStatus('unavailable');
        });
        startProgress();
      }, delay);
    };

    const run = async () => {
      let url = turnPlayableStream(previewUrl, streamUrl);
      if (!url) {
        setPlaybackStatus('resolving');
        try {
          url = await fetchEmbedPreviewStream(currentCard.trackId);
        } catch {
          url = null;
        }
      }
      if (cancelled) return;
      if (!url) {
        setPlaybackStatus('unavailable');
        return;
      }
      schedulePlay(url);
    };

    void run();

    return () => {
      cancelled = true;
      if (playTimer) clearTimeout(playTimer);
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
      audio.pause();
      audio.src = '';
      setTimeLeft(30);
      setProgress(0);
      setPlaybackStatus('idle');
    };
  }, [previewUrl, streamUrl, playAt, currentCard?.trackId]);

  const statusMessage = (() => {
    if (playbackStatus === 'resolving') return 'Hörprobe wird geladen…';
    if (playbackStatus === 'unavailable') return 'Für diesen Song gibt es keine Hörprobe.';
    if (playbackStatus === 'playing') {
      return isActivePlayer ? 'Song läuft…' : 'Song läuft für alle…';
    }
    return isActivePlayer ? 'Hörprobe startet…' : 'Hörprobe startet für alle…';
  })();

  const showDetails = isFlipped && revealedCard;
  const albumArt =
    showDetails && revealedCard
      ? revealedCard.albumArt
      : isActivePlayer && !isFlipped
        ? (currentCard?.albumArt ?? null)
        : null;

  return (
    <>
      <div className="now-playing">
        <div className="album-art-wrap">
          {albumArt ? (
            <>
              <img src={albumArt} alt="Albumcover" />
              {!isFlipped && <div className="album-art-blur">🎵</div>}
            </>
          ) : (
            <div className="album-art-blur">🎵</div>
          )}
        </div>

        <div className="song-info">
          <div className="song-label">
            {isFlipped
              ? 'AUFGEDECKT'
              : isActivePlayer
                ? 'JETZT LÄUFT — ORDNE DIESE KARTE EIN'
                : 'JETZT LÄUFT'}
          </div>
          {showDetails && revealedCard ? (
            <>
              <div className="song-title">{revealedCard.title}</div>
              <div className="song-artist">{revealedCard.artist}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 }}>
                <div className="song-year">{revealedCard.releaseYear}</div>
              </div>
            </>
          ) : (
            <div style={{ fontSize: 13, color: '#6b7280', marginTop: 8 }} data-testid="now-playing-status">
              {statusMessage}
            </div>
          )}
        </div>

        {playbackStatus === 'playing' && (
          <div className="song-timer-wrap">
            <div className="song-timer-label">RESTZEIT</div>
            <div className="song-timer">
              0:{String(Math.ceil(timeLeft)).padStart(2, '0')}
            </div>
          </div>
        )}
      </div>

      <div className="waveform" ref={waveformRef} />
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${progress}%` }} />
      </div>
      <audio ref={audioRef} preload="auto" />
    </>
  );
}

// ── ChallengeBar ──────────────────────────────────────────────────────────────

interface ChallengeBarProps {
  deadline: number | null;
}

function ChallengeBar({ deadline }: ChallengeBarProps) {
  const [seconds, setSeconds] = useState<number>(CHALLENGE_WINDOW_MS / 1000);

  useEffect(() => {
    if (!deadline) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(rem);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [deadline]);

  if (!deadline) return null;

  return (
    <div className="challenge-timer-box challenge-timer-box--compact" aria-live="polite">
      <div className="challenge-timer-count">{seconds}s</div>
      <div className="challenge-timer-label">Zeit zum Anzweifeln</div>
    </div>
  );
}

// ── WinScreen ─────────────────────────────────────────────────────────────────

interface WinScreenProps {
  winnerId: string | null;
  room: Room;
  sessionId: string;
  onBackToLobby: () => void;
  onLeave: () => void;
  onEndGame: () => void;
}

function WinScreen({ winnerId, room, sessionId, onBackToLobby, onLeave, onEndGame }: WinScreenProps) {
  const isCoopWin = winnerId === 'cooperative';
  const isCoopLoss = !winnerId && room.activeRound?.config.mode === 'cooperative';
  const isTeamWin = winnerId && room.teams[winnerId] !== undefined;
  const winner = !isCoopWin && !isTeamWin && winnerId ? room.players[winnerId] : null;
  const winnerTeam = isTeamWin && winnerId ? room.teams[winnerId] : null;
  const isMe = winnerId === sessionId;
  const isMyTeam = winnerId !== null && room.teams[winnerId ?? '']?.playerIds.includes(sessionId);
  const cardsToWin = room.activeRound?.config.cardsToWin ?? CARDS_TO_WIN_DEFAULT;

  let title: string;
  let subtitle: string;
  if (isCoopWin) {
    title = 'Team gewinnt!';
    subtitle = `Ihr habt zusammen ${cardCountLabel(cardsToWin)} erreicht!`;
  } else if (isCoopLoss) {
    title = 'Team verliert';
    subtitle = 'Eure gemeinsamen Token sind aufgebraucht.';
  } else if (winnerTeam) {
    title = isMyTeam ? 'Dein Team gewinnt!' : `${winnerTeam.name} gewinnt!`;
    subtitle = `${winnerTeam.name} hat zuerst ${cardCountLabel(cardsToWin)} erreicht.`;
  } else if (isMe) {
    title = 'Du gewinnst!';
    subtitle = 'Du hast den perfekten Zeitstrahl gebaut!';
  } else if (winner) {
    title = `${winner.displayName} gewinnt!`;
    subtitle = `${winner.displayName} hat zuerst ${cardCountLabel(cardsToWin)} erreicht.`;
  } else {
    title = 'Spiel vorbei!';
    subtitle = 'Der Stapel ist leer.';
  }

  const isOwner = room.ownerId === sessionId;

  return (
    <div className="win-screen">
      <div className="scanlines" />
      <div className="win-trophy">{isCoopLoss ? '💀' : '🏆'}</div>
      <div className="win-title">{title}</div>
      <div className="win-subtitle">{subtitle}</div>

      {/* Round history */}
      {room.roundHistory.length > 0 && (
        <div className="win-history">
          <div className="win-history-title">Bisherige Runden</div>
          {room.roundHistory.map((r, i) => {
            const rWinner = r.winnerId && room.players[r.winnerId]
              ? room.players[r.winnerId].displayName
              : r.winnerId === 'cooperative' ? 'Team' : r.winnerId && room.teams[r.winnerId]
                ? room.teams[r.winnerId].name
                : 'Kein Gewinner';
            return (
              <div key={i} className="win-history-row">
                <span className="win-history-round">Runde {r.roundNumber}</span>
                <span className="win-history-mode">{modeLabel(r.mode)}</span>
                <span className="win-history-winner">{rWinner}</span>
              </div>
            );
          })}
        </div>
      )}

      <div className="win-actions">
        <button className="win-play-again" onClick={onBackToLobby}>
          {isOwner ? '⊕ Zurück zur Lobby' : '← Zurück zur Lobby'}
        </button>
        <button className="win-leave" onClick={onLeave}>
          Raum verlassen
        </button>
        {isOwner && (
          <button className="win-end-game" onClick={onEndGame}>
            ✕ Spiel beenden
          </button>
        )}
      </div>
    </div>
  );
}

// ── Lobby screen ──────────────────────────────────────────────────────────────

const MODES: { value: GameMode; label: string; desc: string }[] = [
  { value: 'original', label: 'Original', desc: '2 Start-Token, Bonus fürs Erraten des Songs' },
  { value: 'pro',      label: 'Pro',      desc: '5 Start-Token, kein Bonus fürs Erraten' },
  { value: 'expert',   label: 'Experte',  desc: '3 Start-Token, kein Bonus fürs Erraten' },
  { value: 'cooperative', label: 'Kooperativ', desc: 'Gemeinsamer Zeitstrahl und Token, Ziel zusammen erreichen' },
];

function modeLabel(mode: GameMode): string {
  return MODES.find((m) => m.value === mode)?.label ?? mode;
}

function cardCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'Karte' : 'Karten'}`;
}

interface LobbyScreenProps {
  room: Room;
  sessionId: string;
  onStartRound: (mode: GameMode, playlistLabel?: string, cardsToWin?: number, tokensEnabled?: boolean, ownerSpectates?: boolean, challengePenalty?: boolean) => void;
  onCreateTeam: (name: string) => void;
  onJoinTeam: (teamId: string) => void;
  onLeaveTeam: () => void;
  onLeave: () => void;
  socketError?: string | null;
  onPreviewPlaylist: (playlistLabel: string) => void;
  onClearPlaylistPreview: () => void;
  playlistPreviewCards: Card[] | null;
  playlistPreviewLoading: boolean;
  onImportReleaseYears: (csv: string) => void;
  yearImportResult: YearImportResult | null;
}

function LobbyScreen({ room, sessionId, onStartRound, onCreateTeam, onJoinTeam, onLeaveTeam, onLeave, socketError, onPreviewPlaylist, onClearPlaylistPreview, playlistPreviewCards, playlistPreviewLoading, onImportReleaseYears, yearImportResult }: LobbyScreenProps) {
  const isOwner = room.ownerId === sessionId;
  const players = Object.values(room.players);
  const [playlistLabel, setPlaylistLabel] = useState('');
  const [mode, setMode] = useState<GameMode>('original');
  // Kept as text so the field can be cleared while typing
  const [cardsToWinText, setCardsToWinText] = useState(
    String(room.activeRound?.config.cardsToWin ?? CARDS_TO_WIN_DEFAULT),
  );
  const cardsToWin = Number(cardsToWinText);
  const cardsToWinValid = Number.isSafeInteger(cardsToWin) && cardsToWin >= CARDS_TO_WIN_MIN;
  const [tokensEnabled, setTokensEnabled] = useState(true);
  const [ownerSpectates, setOwnerSpectates] = useState(room.activeRound?.config.ownerSpectates ?? false);
  const [challengePenalty, setChallengePenalty] = useState(room.activeRound?.config.challengePenalty ?? false);
  // Nothing to take away without tokens, and nobody can challenge in cooperative mode
  const challengePenaltyAvailable = tokensEnabled && mode !== 'cooperative';
  const [starting, setStarting] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');

  useEffect(() => {
    if (socketError) setStarting(false);
  }, [socketError]);

  const myTeam = Object.values(room.teams).find(t => t.playerIds.includes(sessionId));
  const teams = Object.values(room.teams);
  const needsPlayers = ownerSpectates && !players.some(p => p.id !== room.ownerId && p.isConnected);

  function handleStart() {
    setStarting(true);
    onStartRound(
      mode,
      playlistLabel.trim() || undefined,
      cardsToWin,
      tokensEnabled,
      ownerSpectates,
      challengePenalty && challengePenaltyAvailable,
    );
  }

  function handleCreateTeam() {
    const name = newTeamName.trim();
    if (!name) return;
    onCreateTeam(name);
    setNewTeamName('');
  }

  return (
    <div className="lobby-screen" data-testid="lobby-screen">
      <div className="lobby-topic">{room.topic}</div>

      <div className="lobby-player-list">
        {players.map(p => {
          const color = avatarColor(p.displayName);
          return (
            <div key={p.id} className="lobby-player-chip" data-testid="lobby-player">
              <div
                className="player-avatar"
                style={{ background: color + '22', color, width: 24, height: 24, fontSize: 8 }}
              >
                {p.displayName[0]?.toUpperCase()}
              </div>
              <span data-testid="lobby-player-name">{p.displayName}</span>
              {p.id === room.ownerId && (
                <span style={{ fontSize: 10, color: '#fbbf24' }}>★</span>
              )}
            </div>
          );
        })}
      </div>

      {isOwner && (
        <>
          <div className="lobby-playlist-field">
            <PlaylistAutocomplete
              value={playlistLabel}
              onChange={setPlaylistLabel}
              data-testid="playlist-label-input"
            />
            <button
              className="lobby-preview-btn"
              disabled={!playlistLabel.trim() || playlistPreviewLoading}
              onClick={() => onPreviewPlaylist(playlistLabel.trim())}
              data-testid="preview-tracks-btn"
            >
              {playlistPreviewLoading ? '…' : '🔍 Vorschau'}
            </button>
          </div>

          {playlistPreviewCards && (
            <TrackPreviewModal
              cards={playlistPreviewCards}
              onClose={onClearPlaylistPreview}
              onImportYears={onImportReleaseYears}
              importResult={yearImportResult}
              importError={socketError ?? null}
            />
          )}

          <div className="lobby-config-section">
            <div className="lobby-config-label">Spielmodus</div>
            <div className="lobby-mode-grid" data-testid="mode-selector">
              {MODES.map(m => (
                <label
                  key={m.value}
                  className={`lobby-mode-option${mode === m.value ? ' selected' : ''}`}
                  data-testid={`mode-option-${m.value}`}
                >
                  <input
                    type="radio"
                    name="game-mode"
                    value={m.value}
                    checked={mode === m.value}
                    onChange={() => setMode(m.value)}
                    style={{ display: 'none' }}
                  />
                  <div className="lobby-mode-name">{m.label}</div>
                  <div className="lobby-mode-desc">{m.desc}</div>
                </label>
              ))}
            </div>

            <div className="lobby-config-row">
              <label className="lobby-config-label" htmlFor="cards-to-win">
                Karten zum Sieg
              </label>
              <input
                id="cards-to-win"
                className={`form-input${cardsToWinValid ? '' : ' err'}`}
                type="number"
                inputMode="numeric"
                min={CARDS_TO_WIN_MIN}
                step={1}
                value={cardsToWinText}
                onChange={e => setCardsToWinText(e.target.value)}
                data-testid="cards-to-win-input"
                style={{ width: 96 }}
              />
            </div>

            <div className="lobby-config-row">
              <label className="lobby-config-label" htmlFor="tokens-enabled">
                Token aktiviert
              </label>
              <input
                id="tokens-enabled"
                type="checkbox"
                checked={tokensEnabled}
                onChange={e => setTokensEnabled(e.target.checked)}
                data-testid="tokens-enabled-toggle"
              />
            </div>

            <div className="lobby-config-row">
              <label className="lobby-config-label" htmlFor="challenge-penalty">
                Bei richtigem Anzweifeln wird ein Token abgezogen
              </label>
              <input
                id="challenge-penalty"
                type="checkbox"
                checked={challengePenalty && challengePenaltyAvailable}
                disabled={!challengePenaltyAvailable}
                onChange={e => setChallengePenalty(e.target.checked)}
                data-testid="challenge-penalty-toggle"
              />
            </div>
            {challengePenalty && challengePenaltyAvailable && (
              <div className="lobby-config-hint" data-testid="challenge-penalty-hint" style={{ marginBottom: 10 }}>
                Liegt die Karte falsch, verliert 1 Token, wer sie gelegt hat. Die Karte wird abgelegt statt geklaut.
                Liegt sie richtig, verliert 1 Token, wer angezweifelt hat.
              </div>
            )}

            <div className="lobby-config-row">
              <label className="lobby-config-label" htmlFor="owner-spectates">
                Ich schaue nur zu
              </label>
              <input
                id="owner-spectates"
                type="checkbox"
                checked={ownerSpectates}
                onChange={e => setOwnerSpectates(e.target.checked)}
                data-testid="owner-spectates-toggle"
              />
            </div>
            {ownerSpectates && (
              <div className="lobby-config-hint" data-testid="owner-spectates-hint">
                {needsPlayers
                  ? 'Es fehlt noch mindestens ein Mitspieler. Lass ihn oben den QR-Code scannen.'
                  : 'Dieser Bildschirm zeigt das Spiel, die anderen spielen auf ihren Geräten.'}
              </div>
            )}
          </div>
        </>
      )}

      {/* ── Teams section ── */}
      <div className="lobby-teams-section">
        <div className="lobby-config-label">Teams (optional)</div>

        {teams.length > 0 && (
          <div className="lobby-teams-list" data-testid="teams-list">
            {teams.map(team => {
              const isMyTeamRow = team.id === myTeam?.id;
              return (
                <div key={team.id} className={`lobby-team-row${isMyTeamRow ? ' my-team' : ''}`} data-testid="team-row">
                  <div className="lobby-team-name">{team.name}</div>
                  <div className="lobby-team-members">
                    {team.playerIds.map(pid => (
                      <span key={pid} className="lobby-team-member">
                        {room.players[pid]?.displayName ?? pid}
                      </span>
                    ))}
                  </div>
                  {!isMyTeamRow ? (
                    <button
                      className="lobby-team-btn"
                      onClick={() => onJoinTeam(team.id)}
                      data-testid="join-team-btn"
                    >
                      Beitreten
                    </button>
                  ) : (
                    <button
                      className="lobby-team-btn leave"
                      onClick={onLeaveTeam}
                      data-testid="leave-team-btn"
                    >
                      Verlassen
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="lobby-create-team-row">
          <input
            className="form-input"
            type="text"
            placeholder="Neuer Teamname…"
            maxLength={20}
            value={newTeamName}
            onChange={e => setNewTeamName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleCreateTeam()}
            data-testid="new-team-name-input"
            style={{ flex: 1, minWidth: 0 }}
          />
          <button
            className="lobby-team-btn"
            disabled={!newTeamName.trim()}
            onClick={handleCreateTeam}
            data-testid="create-team-btn"
          >
            + Erstellen
          </button>
        </div>
      </div>

      {socketError && (
        <div className="server-error-msg">{socketError}</div>
      )}

      {isOwner ? (
        <button
          className="lobby-start-btn"
          disabled={players.length < 1 || starting || needsPlayers || !cardsToWinValid}
          onClick={handleStart}
          data-testid="start-round-btn"
        >
          {starting ? 'Startet…' : '▶ Runde starten'}
        </button>
      ) : (
        <div className="lobby-waiting">
          Warten, bis {room.players[room.ownerId]?.displayName ?? 'der Host'} startet...
        </div>
      )}

      <button className="lobby-leave-btn" onClick={onLeave} data-testid="leave-btn">
        ← Raum verlassen
      </button>
    </div>
  );
}

// ── TokenPanel ────────────────────────────────────────────────────────────────

interface TokenPanelProps {
  myTokens: number;
}

function TokenPanel({ myTokens }: TokenPanelProps) {
  return (
    <div className="token-panel-header">
      <span className="token-panel-label">DEINE TOKEN</span>
      <div className="token-row">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className={`token-circle${i >= myTokens ? ' empty' : ''}`}>
            {i < myTokens ? '🪙' : ''}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Main GameRoom component ───────────────────────────────────────────────────

export interface GameRoomProps {
  room: Room;
  createdRoom: boolean;
  currentCard: CardHidden | null;
  activePlayerId: string | null;
  previewUrl: string | null;
  streamUrl: string | null;
  playAt: number | null;
  timelineLength: number;
  lastFlip: {
    card: Card;
    correct: boolean;
    activePlayerId: string;
    placedPosition: number;
    challengeResults: ChallengeResult[];
  } | null;
  roundEnded: { winnerId: string | null } | null;
  myTokens: number;
  sessionId: string;
  socketError?: string | null;
  onStartRound: (mode: GameMode, playlistLabel?: string, cardsToWin?: number, tokensEnabled?: boolean, ownerSpectates?: boolean, challengePenalty?: boolean) => void;
  onPlaceCard: (position: number) => void;
  onChallengeCard: () => void;
  onSkipCard: () => void;
  onNameSong: (title: string, artist: string, year?: number) => void;
  onBuyCard: () => void;
  onDismissRoundEnd: () => void;
  onCreateTeam: (name: string) => void;
  onJoinTeam: (teamId: string) => void;
  onLeaveTeam: () => void;
  onEndGame: () => void;
  onLeave: () => void;
  onPreviewPlaylist: (playlistLabel: string) => void;
  onClearPlaylistPreview: () => void;
  playlistPreviewCards: Card[] | null;
  playlistPreviewLoading: boolean;
  onImportReleaseYears: (csv: string) => void;
  yearImportResult: YearImportResult | null;
}

export default function GameRoom({
  room,
  createdRoom,
  currentCard,
  activePlayerId,
  previewUrl,
  streamUrl,
  playAt,
  lastFlip,
  roundEnded,
  myTokens,
  sessionId,
  socketError,
  onStartRound,
  onPlaceCard,
  onChallengeCard,
  onSkipCard,
  onNameSong,
  onBuyCard,
  onDismissRoundEnd,
  onCreateTeam,
  onJoinTeam,
  onLeaveTeam,
  onEndGame,
  onLeave,
  onPreviewPlaylist,
  onClearPlaylistPreview,
  playlistPreviewCards,
  playlistPreviewLoading,
  onImportReleaseYears,
  yearImportResult,
}: GameRoomProps) {
  // The invite pops up once for whoever just created the room
  const [showInvite, setShowInvite] = useState(createdRoom);
  const closeInvite = useCallback(() => setShowInvite(false), []);
  const [selectedPosition, setSelectedPosition] = useState<number | null>(null);
  const [showFlipResult, setShowFlipResult] = useState(false);
  const [flipRevealSnapshot, setFlipRevealSnapshot] = useState<{
    position: number;
    card: Card;
    correct: boolean;
    timelineEntityId: string;
  } | null>(null);
  const [hasChallenged, setHasChallenged] = useState(false);
  const [nameSongTitle, setNameSongTitle] = useState('');
  const [nameSongArtist, setNameSongArtist] = useState('');
  const [nameSongYear, setNameSongYear] = useState('');

  const round = room.activeRound;
  const isCooperative = round?.config.mode === 'cooperative';
  const myTeamId = Object.entries(room.teams).find(([, t]) => t.playerIds.includes(sessionId))?.[0];
  const isSpectator = room.players[sessionId]?.isSpectator === true;
  const resolvedActivePlayerId =
    activePlayerId ?? round?.currentTurn?.activeId ?? null;
  const isActivePlayer = !isSpectator && (isCooperative
    ? resolvedActivePlayerId !== null  // anyone can act in cooperative (handled server-side)
    : room.useTeams && myTeamId
      ? resolvedActivePlayerId === myTeamId
      : resolvedActivePlayerId === sessionId);
  const timelineKey = isCooperative ? 'cooperative' : (room.useTeams && myTeamId ? myTeamId : sessionId);
  const myTimeline = round?.timelines[timelineKey];
  const myCards = myTimeline?.cards ?? [];
  const activeEntityId =
    resolvedActivePlayerId && round
      ? activeEntityIdFromRoom(room, resolvedActivePlayerId)
      : null;
  const activeTimeline =
    activeEntityId && round ? round.timelines[activeEntityId] : undefined;
  const activeCards = activeTimeline?.cards ?? [];
  const watchingOther =
    room.status === 'round_active' &&
    (isSpectator || (!isCooperative && !isActivePlayer));

  // Current turn phase
  const currentTurn = round?.currentTurn;
  const isInChallengePhase = currentTurn?.phase === 'challenge';
  const isInFlipPhase = currentTurn?.phase === 'flip';
  const placedPosition =
    currentTurn?.placedPosition !== undefined && currentTurn?.placedPosition !== null
      ? currentTurn.placedPosition
      : null;
  const challengeDeadline = isInChallengePhase ? (currentTurn?.challengeDeadline ?? null) : null;

  const activeName = activePlayerDisplayName(room, resolvedActivePlayerId);
  const mainTimelineLabel = watchingOther
    ? `ZEITSTRAHL VON ${activeName.toUpperCase()} — schau, wo die Karte landet`
    : isActivePlayer
      ? 'DEIN ZEITSTRAHL — Zieh die Karte in eine Lücke oder klick eine Lücke an'
      : 'ZEITSTRAHL';
  const mainCards = watchingOther ? activeCards : myCards;
  const mainTimelineEntityId = watchingOther ? activeEntityId : timelineKey;
  const flipReveal =
    showFlipResult &&
    flipRevealSnapshot &&
    flipRevealSnapshot.timelineEntityId === mainTimelineEntityId
      ? {
          position: flipRevealSnapshot.position,
          card: flipRevealSnapshot.card,
          correct: flipRevealSnapshot.correct,
        }
      : null;

  const logEntries = useMemo(
    () => renderGameLog(round?.gameLog),
    [round?.gameLog],
  );

  useEffect(() => {
    if (room.status === 'round_active') closeInvite();
  }, [room.status, closeInvite]);

  // Reset challenge flag when a new place phase starts
  useEffect(() => {
    if (currentTurn?.phase === 'place') {
      setHasChallenged(false);
    }
  }, [resolvedActivePlayerId, currentTurn?.phase]);

  // Show flip result for FLIP_REVEAL_DISPLAY_MS (survives turn:started clearing lastFlip)
  useEffect(() => {
    if (!lastFlip || !round) return;
    const timelineEntityId = activeEntityIdFromRoom(room, lastFlip.activePlayerId);
    setFlipRevealSnapshot({
      position: lastFlip.placedPosition,
      card: lastFlip.card,
      correct: lastFlip.correct,
      timelineEntityId,
    });
    setShowFlipResult(true);
    setSelectedPosition(null);
  }, [lastFlip]);

  useEffect(() => {
    if (!showFlipResult) return;
    const dismiss = () => {
      setShowFlipResult(false);
      setFlipRevealSnapshot(null);
    };
    const timer = setTimeout(dismiss, FLIP_REVEAL_DISPLAY_MS);
    const handler = () => dismiss();
    window.addEventListener('keydown', handler);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handler);
    };
  }, [showFlipResult]);

  function handleSelectPosition(pos: number) {
    setSelectedPosition(pos);
  }

  function handleConfirmPlace() {
    if (selectedPosition === null) return;
    onPlaceCard(selectedPosition);
    setSelectedPosition(null);
  }

  function handleChallenge() {
    if (hasChallenged) return;
    onChallengeCard();
    setHasChallenged(true);
  }

  // Game over screen — room permanently ended by owner
  if (room.status === 'game_over') {
    return (
      <div className="win-screen">
        <div className="scanlines" />
        <div className="win-trophy">🎮</div>
        <div className="win-title">Spiel vorbei</div>
        <div className="win-subtitle">Danke fürs Mitspielen!</div>
        {room.roundHistory.length > 0 && (
          <div className="win-history">
            <div className="win-history-title">Bisherige Runden</div>
            {room.roundHistory.map((r, i) => {
              const rWinner = r.winnerId && room.players[r.winnerId]
                ? room.players[r.winnerId].displayName
                : r.winnerId === 'cooperative' ? 'Team'
                : r.winnerId && room.teams[r.winnerId] ? room.teams[r.winnerId].name
                : 'Kein Gewinner';
              return (
                <div key={i} className="win-history-row">
                  <span className="win-history-round">Runde {r.roundNumber}</span>
                  <span className="win-history-mode">{modeLabel(r.mode)}</span>
                  <span className="win-history-winner">{rWinner}</span>
                </div>
              );
            })}
          </div>
        )}
        <div className="win-actions">
          <button className="win-leave" onClick={onLeave}>← Verlassen</button>
        </div>
      </div>
    );
  }

  // Win screen — shown first so dismiss → lobby transition works
  if (roundEnded) {
    return (
      <WinScreen
        winnerId={roundEnded.winnerId}
        room={room}
        sessionId={sessionId}
        onBackToLobby={onDismissRoundEnd}
        onLeave={onLeave}
        onEndGame={onEndGame}
      />
    );
  }

  // In lobby (or round_ended after dismissing win screen)
  if (room.status === 'lobby' || room.status === 'round_ended') {
    return (
      <div className="game-root">
        <div className="scanlines" />
        <header className="game-header">
          <HitsterLogo />
          <div className="room-code-badge">RAUM: {room.code}</div>
          <div className="game-header-actions">
            <button type="button" className="header-invite-btn" onClick={() => setShowInvite(true)} data-testid="invite-btn">
              QR-Code
            </button>
            <button type="button" className="header-leave-btn" onClick={onLeave} data-testid="leave-btn">
              Verlassen
            </button>
          </div>
        </header>
        {showInvite && <InviteModal roomCode={room.code} onClose={closeInvite} />}
        <LobbyScreen
          room={room}
          sessionId={sessionId}
          onStartRound={onStartRound}
          onLeave={onLeave}
          onCreateTeam={onCreateTeam}
          onJoinTeam={onJoinTeam}
          onLeaveTeam={onLeaveTeam}
          socketError={socketError}
          onPreviewPlaylist={onPreviewPlaylist}
          onClearPlaylistPreview={onClearPlaylistPreview}
          playlistPreviewCards={playlistPreviewCards}
          playlistPreviewLoading={playlistPreviewLoading}
          onImportReleaseYears={onImportReleaseYears}
          yearImportResult={yearImportResult}
        />
      </div>
    );
  }

  // Active round
  const isFlipped = isInFlipPhase || showFlipResult;
  const revealedCard = lastFlip?.card ?? null;

  return (
    <div className="game-root" data-testid="round-active">
      <div className="scanlines" />

      {/* Header */}
      <header className="game-header">
        <HitsterLogo />
        <div className="room-code-badge">RAUM: {room.code}</div>
        <div className="game-header-actions">
          {!isSpectator && <TokenPanel myTokens={myTokens} />}
          <button type="button" className="header-leave-btn" onClick={onLeave} data-testid="leave-btn">
            Verlassen
          </button>
        </div>
      </header>

      <div className="game-main">
        {/* LEFT: Player list */}
        <PlayerList
          room={room}
          activePlayerId={resolvedActivePlayerId}
          activeTurnLabel={activeName}
          isMyTurn={isActivePlayer && !isSpectator}
          sessionId={sessionId}
        />

        {/* CENTER: Gameplay */}
        <div className={`center-col${showFlipResult ? ' center-col--reveal-active' : ''}`}>
          {isSpectator && (
            <div className="spectator-banner" role="status" aria-live="polite">
              <div className="spectator-banner__title">
                <span className="spectator-banner__icon" aria-hidden>
                  👁
                </span>
                Zuschauermodus
              </div>
              <p className="spectator-banner__hint">
                {round?.config.ownerSpectates && room.ownerId === sessionId
                  ? 'Dieser Bildschirm zeigt das Spiel. Gespielt wird auf den anderen Geräten.'
                  : 'Du schaust in dieser Runde zu. Ab der nächsten Runde spielst du mit.'}
              </p>
            </div>
          )}
          <AudioPlayer
            previewUrl={previewUrl}
            streamUrl={streamUrl}
            playAt={playAt}
            currentCard={currentCard}
            revealedCard={revealedCard}
            isFlipped={isFlipped}
            isActivePlayer={isActivePlayer}
          />

          {isCooperative && round && (round.tokens['cooperative'] ?? 0) <= 2 && (
            <div className="coop-token-warning">
              ⚠ Nur noch {round.tokens['cooperative'] ?? 0} {round.tokens['cooperative'] === 1 ? 'gemeinsamer' : 'gemeinsame'} Token übrig!
            </div>
          )}

          <div className={watchingOther ? 'center-timeline-stack' : undefined}>
            <TimelineView
              cards={mainCards}
              pendingCard={isActivePlayer ? currentCard : null}
              label={mainTimelineLabel}
              readOnly={watchingOther}
              isActivePlayer={isActivePlayer}
              placedPosition={placedPosition}
              selectedPosition={selectedPosition}
              onSelectPosition={handleSelectPosition}
              isInChallengePhase={isInChallengePhase}
              showPlacementToAll={watchingOther || isInChallengePhase}
              testId={watchingOther ? 'watch-timeline' : 'main-timeline'}
              showHitsterUnderPlacement={
                watchingOther &&
                isInChallengePhase &&
                !isSpectator &&
                !isCooperative
              }
              challengeDeadline={challengeDeadline}
              onChallenge={handleChallenge}
              hasChallenged={hasChallenged}
              flipReveal={flipReveal}
            />

            {watchingOther && !isSpectator && (
              <TimelineView
                cards={myCards}
                pendingCard={null}
                label="DEIN ZEITSTRAHL — du bist nicht dran"
                readOnly
                placedPosition={null}
                selectedPosition={null}
                onSelectPosition={() => {}}
                isInChallengePhase={false}
                testId="my-timeline-disabled"
              />
            )}
          </div>

          {/* Actions bar */}
          <div className="actions-bar">
            {isActivePlayer && currentCard && placedPosition === null && (
              <button
                className="action-btn btn-confirm"
                disabled={selectedPosition === null}
                onClick={handleConfirmPlace}
              >
                PLATZ BESTÄTIGEN
              </button>
            )}

            {isActivePlayer && currentCard && !isInChallengePhase && (
              <button
                className="action-btn btn-skip-action"
                data-testid="skip-btn"
                disabled={myTokens < 1}
                onClick={onSkipCard}
              >
                ÜBERSPRINGEN (1🪙)
              </button>
            )}

            {isActivePlayer && currentCard && !isInChallengePhase && currentTurn?.phase === 'place' && (
              <button
                className="action-btn btn-buy-action"
                data-testid="buy-btn"
                disabled={myTokens < 3}
                onClick={onBuyCard}
                title="Gib 3 Token aus, um ohne Anhören zu platzieren — dafür setzt du beim nächsten Zug aus"
              >
                KAUFEN (3🪙)
              </button>
            )}

          </div>
        </div>

        {/* RIGHT: Game log + challenge timer */}
        <div className="right-side-panel">
          <div className="panel-title">Spielverlauf</div>

          {isInChallengePhase && !isCooperative && !isSpectator && (
            <ChallengeBar deadline={challengeDeadline} />
          )}

          <div className="game-log game-log--prominent">
            {logEntries.map(entry => (
              <div
                key={entry.id}
                className="log-entry"
                dangerouslySetInnerHTML={{ __html: entry.html }}
              />
            ))}
            {logEntries.length === 0 && (
              <div style={{ color: '#374151', fontSize: 12 }}>Hier erscheint der Spielverlauf.</div>
            )}
          </div>

          {/* Name song panel */}
          {isActivePlayer && currentCard && !isInChallengePhase && (
            <div style={{ marginTop: 24 }}>
              <div className="panel-title">
                {round?.config.mode === 'pro' || round?.config.mode === 'expert'
                  ? 'Song erraten (nötig zum Punkten)'
                  : 'Song erraten (+1🪙)'}
              </div>
              <div className="name-song-form">
                <input
                  className="name-song-input"
                  data-testid="name-song-title"
                  placeholder="Titel"
                  value={nameSongTitle}
                  onChange={e => setNameSongTitle(e.target.value)}
                />
              </div>
              <div className="name-song-form" style={{ marginTop: 6 }}>
                <input
                  className="name-song-input"
                  data-testid="name-song-artist"
                  placeholder="Interpret"
                  value={nameSongArtist}
                  onChange={e => setNameSongArtist(e.target.value)}
                />
              </div>
              {round?.config.mode === 'expert' && (
                <div className="name-song-form" style={{ marginTop: 6 }}>
                  <input
                    className="name-song-input"
                    data-testid="name-song-year"
                    type="number"
                    placeholder="Jahr"
                    value={nameSongYear}
                    onChange={e => setNameSongYear(e.target.value)}
                  />
                </div>
              )}
              <div className="name-song-form" style={{ marginTop: 6 }}>
                <button
                  className="name-song-submit"
                  data-testid="name-song-submit"
                  disabled={
                    !nameSongTitle.trim() ||
                    !nameSongArtist.trim() ||
                    (round?.config.mode === 'expert' && !nameSongYear)
                  }
                  onClick={() => {
                    const year = round?.config.mode === 'expert' ? Number(nameSongYear) : undefined;
                    onNameSong(nameSongTitle.trim(), nameSongArtist.trim(), year);
                    setNameSongTitle('');
                    setNameSongArtist('');
                    setNameSongYear('');
                  }}
                >
                  Absenden
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
