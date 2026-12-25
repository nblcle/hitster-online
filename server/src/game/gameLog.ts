import { randomUUID } from 'crypto';
import type { Card, ChallengeResult, GameLogEntry, Room } from '../../../shared/types';

/** Keep in sync with shared/constants.ts (not imported — Jest loads shared as ESM). */
const CHALLENGE_WINDOW_MS = 3_000;
const GAME_LOG_MAX_ENTRIES = 50;

export function participantDisplayName(room: Room, participantId: string): string {
  const player = room.players[participantId];
  if (player) return player.displayName;
  const team = room.teams[participantId];
  if (team) return team.name;
  const teamByMember = Object.values(room.teams).find((t) => t.playerIds.includes(participantId));
  return teamByMember?.name ?? participantId;
}

function pushLog(room: Room, entry: GameLogEntry): Room {
  if (!room.activeRound) return room;
  const prev = room.activeRound.gameLog ?? [];
  const gameLog = [...prev, entry].slice(-GAME_LOG_MAX_ENTRIES);
  return { ...room, activeRound: { ...room.activeRound, gameLog } };
}

export function logAction(
  room: Room,
  who: string,
  action: string,
  consequence: string,
): Room {
  return pushLog(room, { id: randomUUID(), who, action, consequence });
}

export function logFlip(room: Room, title: string, correct: boolean): Room {
  return pushLog(room, { id: randomUUID(), title, correct });
}

export function logRoundStarted(room: Room): Room {
  const n = room.activeRound?.roundNumber ?? 1;
  return logAction(room, 'Spiel', 'Runde gestartet', `Runde ${n} läuft`);
}

export function logPlacement(room: Room, activeParticipantId: string): Room {
  const who = participantDisplayName(room, activeParticipantId);
  const secs = CHALLENGE_WINDOW_MS / 1000;
  return logAction(
    room,
    who,
    'hat eine Karte gelegt',
    `${secs}s Zeit, um den Platz anzuzweifeln`,
  );
}

export function logChallenge(room: Room, challengerId: string): Room {
  const who = participantDisplayName(room, challengerId);
  return logAction(room, who, 'zweifelt an', 'Der Platz wird überprüft');
}

export function logFlipResolution(
  room: Room,
  activeParticipantId: string,
  card: Card,
  correct: boolean,
  challengeResults: ChallengeResult[],
): Room {
  const placer = participantDisplayName(room, activeParticipantId);
  const placementResult = correct
    ? `Richtig – die Karte bleibt auf dem Zeitstrahl`
    : `Falsch – die Karte wird abgelegt`;

  let updated = logAction(room, placer, 'deckt auf', placementResult);
  for (const cr of challengeResults) {
    const challenger = participantDisplayName(room, cr.challengerId);
    if (cr.outcome === 'stole_card') {
      updated = logAction(
        updated,
        challenger,
        'hat angezweifelt',
        `${placer} lag falsch – ${challenger} klaut die Karte`,
      );
    } else if (cr.outcome === 'placer_lost_token') {
      updated = logAction(
        updated,
        challenger,
        'hat angezweifelt',
        `${placer} lag falsch und verliert 1 Token`,
      );
    } else {
      updated = logAction(
        updated,
        challenger,
        'hat angezweifelt',
        `${placer} lag richtig – ${challenger} verliert 1 Token`,
      );
    }
  }
  return logFlip(updated, card.title, correct);
}

export function logSkip(room: Room, participantId: string): Room {
  const who = participantDisplayName(room, participantId);
  return logAction(room, who, 'überspringt', 'Neue Karte gezogen – der Zug geht weiter');
}

export function logAutoSkip(
  room: Room,
  participantId: string,
  reason: 'disconnect' | 'timeout',
): Room {
  const who = participantDisplayName(room, participantId);
  const consequence =
    reason === 'timeout' ? 'Zeit abgelaufen – Zug übersprungen' : 'Verbindung getrennt – Zug übersprungen';
  return logAction(room, who, 'setzt aus', consequence);
}
