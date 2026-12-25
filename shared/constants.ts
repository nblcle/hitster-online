/** Cards on a timeline to win a round. The owner may pick any higher number the deck can supply. */
export const CARDS_TO_WIN_DEFAULT = 6;
export const CARDS_TO_WIN_MIN = 1;

/** HITSTER! challenge window after placement (ms). Server may shorten in TEST_MODE. */
export const CHALLENGE_WINDOW_MS = 3_000;

/** Max game-log lines kept per round (newest dropped). */
export const GAME_LOG_MAX_ENTRIES = 50;

/** How long the inline flip reveal (card + badge) stays visible before the next turn or the win screen (ms). */
export const FLIP_REVEAL_DISPLAY_MS = 4_000;

/** Max time to listen and place before the turn is auto-skipped (ms). Server may shorten in TEST_MODE. */
export const TURN_PLACE_TIMEOUT_MS = 30_000;
