/**
 * E2E tests for the Hitster Online room lobby scenarios.
 *
 * Run with:
 *   npm run test:e2e
 *
 * Requires TEST_MODE=true server + Vite client (started automatically by
 * playwright.config.ts webServer entries).
 */

import { readFile } from 'fs/promises';
import { test, expect, Browser, BrowserContext, Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function enterName(page: Page, name: string) {
  await page.goto('/');
  await page.fill('[data-testid="name-input"]', name);
}

async function createRoom(page: Page, topic: string): Promise<string> {
  const uniqueTopic = `${topic} ${Date.now()}`;
  await page.click('button:has-text("Raum erstellen")');
  await page.waitForSelector('.modal-box');
  await page.fill('.modal-box input[type="text"]', uniqueTopic);
  await page.click('.modal-box button:has-text("Erstellen")');
  await expect(page.locator('[data-testid="lobby-screen"]')).toBeVisible({ timeout: 8_000 });
  // The invite QR code pops up for the creator
  await page.click('[data-testid="invite-close-btn"]');
  return uniqueTopic;
}

async function startRound(page: Page, playlistLabel?: string) {
  if (playlistLabel) {
    await page.fill('[data-testid="playlist-label-input"]', playlistLabel);
  }
  await page.click('[data-testid="start-round-btn"]');
}

async function waitForRooms(page: Page, timeout = 6_000): Promise<void> {
  // The room list polls every 2s; wait up to 6s for at least one card
  await expect(page.locator('.room-card').first()).toBeVisible({ timeout });
}

async function joinRoomByClick(page: Page, roomTopic: string): Promise<void> {
  await waitForRooms(page);
  const card = page.locator('[data-testid="room-card-joinable"].lobby', { hasText: roomTopic }).first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.click();
  await expect(page.locator('[data-testid="lobby-screen"]')).toBeVisible({ timeout: 8_000 });
}

async function spectateActiveRoom(page: Page, roomTopic: string): Promise<void> {
  await waitForRooms(page);
  const card = page.locator('[data-testid="room-card-joinable"]', { hasText: roomTopic }).first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.click();
  await expect(page.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });
  await expect(page.locator('.spectator-banner')).toBeVisible({ timeout: 8_000 });
}

// ---------------------------------------------------------------------------
// 1. Name persists when returning to the lobby
// ---------------------------------------------------------------------------

test('name persists after leaving a room', async ({ page }) => {
  await enterName(page, 'PersistBot');
  await createRoom(page, 'Persistence Test');

  // Verify we're in the room lobby
  await expect(page.locator('[data-testid="lobby-screen"]')).toBeVisible();

  // Leave the room
  await page.click('[data-testid="leave-btn"]');

  // Back at entry page — check the name is pre-filled from sessionStorage
  await expect(page.locator('[data-testid="name-input"]')).toHaveValue('PersistBot');

  // Display name preview chip should show "PersistBot"
  await expect(page.locator('.pr-name')).toHaveText('PersistBot');
});

// ---------------------------------------------------------------------------
// 1b. A name is required to create or join a room
// ---------------------------------------------------------------------------

test('a name is required to create or join a room', async ({ browser }: { browser: Browser }) => {
  const ctx1: BrowserContext = await browser.newContext();
  const ctx2: BrowserContext = await browser.newContext();
  const p1: Page = await ctx1.newPage();
  const p2: Page = await ctx2.newPage();

  try {
    await enterName(p1, 'NameHost');
    const roomTopic = await createRoom(p1, 'Name Required');

    await enterName(p2, '   ');
    await expect(p2.locator('button:has-text("Raum erstellen")')).toBeDisabled();
    await p2.locator('[data-testid="room-card-joinable"]', { hasText: roomTopic }).first().click();
    await expect(p2.locator('.err-msg')).toHaveText('Gib zuerst deinen Namen ein');
    await expect(p2.locator('[data-testid="lobby-screen"]')).toBeHidden();

    await p2.fill('[data-testid="name-input"]', 'NameGuest');
    await expect(p2.locator('.err-msg')).toBeHidden();
    await joinRoomByClick(p2, roomTopic);
    await expect(p1.locator('[data-testid="lobby-screen"]')).toContainText('NameGuest');
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

// ---------------------------------------------------------------------------
// 2. Start a game → room shows LIVE in lobby with current user as participant
// ---------------------------------------------------------------------------

test('active game appears in lobby with correct status and participant', async ({ browser }: { browser: Browser }) => {
  const ctx1: BrowserContext = await browser.newContext();
  const ctx2: BrowserContext = await browser.newContext();
  const p1: Page = await ctx1.newPage();
  const p2: Page = await ctx2.newPage();

  try {
    await enterName(p1, 'HostPlayer');
    const roomCode = await createRoom(p1, 'Active Game Room');
    await startRound(p1);

    // p1 is now in an active game — wait for game screen to appear
    await expect(p1.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });

    // p2 opens the entry page — room browser should show the room as LIVE
    await p2.goto('/');
    await waitForRooms(p2);

    const card = p2.locator('.room-card', { hasText: roomCode }).first();
    await expect(card).toBeVisible();
    await expect(card.locator('.status-badge')).toHaveText('LIVE');
    await expect(card).toContainText('HostPlayer');
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

// ---------------------------------------------------------------------------
// 3. Create a room with genre "90's rock" — visible in lobby
// ---------------------------------------------------------------------------

test("room with genre '90s rock' appears in lobby with genre label", async ({ browser }: { browser: Browser }) => {
  const ctx1: BrowserContext = await browser.newContext();
  const ctx2: BrowserContext = await browser.newContext();
  const p1: Page = await ctx1.newPage();
  const p2: Page = await ctx2.newPage();

  try {
    await enterName(p1, 'RockBot');
    const roomCode = await createRoom(p1, '90s Rock Night');
    await startRound(p1, "90's rock");

    // p2 checks lobby
    await p2.goto('/');
    await waitForRooms(p2);

    const card = p2.locator('.room-card', { hasText: roomCode }).first();
    await expect(card).toBeVisible();
    await expect(card.locator('.rc-genre')).toHaveText("90's rock");
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

// ---------------------------------------------------------------------------
// 4. Create a room with a Spotify playlist URL — game starts (TEST_MODE uses mock tracks)
// ---------------------------------------------------------------------------

test('room with Spotify playlist URL starts successfully in TEST_MODE', async ({ browser }: { browser: Browser }) => {
  const ctx1: BrowserContext = await browser.newContext();
  const ctx2: BrowserContext = await browser.newContext();
  const p1: Page = await ctx1.newPage();
  const p2: Page = await ctx2.newPage();

  const spotifyUrl = 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M';

  try {
    await enterName(p1, 'SpotifyBot');
    const roomCode = await createRoom(p1, 'Spotify Classics');
    await startRound(p1, spotifyUrl);

    // Round should start (TEST_MODE uses mock tracks regardless of URL)
    await expect(p1.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });

    // Room appears in lobby with LIVE status
    await p2.goto('/');
    await waitForRooms(p2);

    const card = p2.locator('.room-card', { hasText: roomCode }).first();
    await expect(card).toBeVisible();
    await expect(card.locator('.status-badge')).toHaveText('LIVE');
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

// ---------------------------------------------------------------------------
// 5. All rooms from tests 3 & 4 are visible simultaneously in lobby
// ---------------------------------------------------------------------------

test('multiple rooms are all visible in the lobby at the same time', async ({ browser }: { browser: Browser }) => {
  const contexts: BrowserContext[] = [];
  const pages: Page[] = [];
  const roomCodes: string[] = [];

  const rooms = [
    { name: 'Multi1', topic: 'Multi Room A', genre: 'pop' },
    { name: 'Multi2', topic: 'Multi Room B', genre: 'jazz' },
    { name: 'Multi3', topic: 'Multi Room C', genre: 'rock' },
  ];

  try {
    // Create all rooms concurrently
    for (const r of rooms) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      contexts.push(ctx);
      pages.push(page);

      await enterName(page, r.name);
      const code = await createRoom(page, r.topic);
      roomCodes.push(code);
      await startRound(page, r.genre);
    }

    // Observer page checks all rooms are visible
    const observer = await browser.newPage();
    await observer.goto('/');
    await waitForRooms(observer);

    for (let i = 0; i < roomCodes.length; i++) {
      await expect(observer.locator('.room-card', { hasText: roomCodes[i] }).first()).toBeVisible();
    }

    await observer.close();
  } finally {
    for (const ctx of contexts) await ctx.close();
  }
});

// ---------------------------------------------------------------------------
// 6a. Start round button works — transitions lobby to active game
// ---------------------------------------------------------------------------

test('start round button transitions lobby to active game', async ({ page }) => {
  await enterName(page, 'StarterBot');
  await createRoom(page, 'Start Button Test');

  // Verify we are in the lobby
  await expect(page.locator('[data-testid="lobby-screen"]')).toBeVisible();

  // Click Start Round
  await page.click('[data-testid="start-round-btn"]');

  // Should transition to active game within 8s
  await expect(page.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });
});

// ---------------------------------------------------------------------------
// 6b. Start round button shows loading state while connecting
// ---------------------------------------------------------------------------

test('start round button disables while starting', async ({ page }) => {
  await enterName(page, 'DisablerBot');
  await createRoom(page, 'Disable Test');

  await expect(page.locator('[data-testid="start-round-btn"]')).toBeEnabled();
  await page.click('[data-testid="start-round-btn"]');

  // After click: button is either disabled/loading OR we're already in the game
  await expect(async () => {
    const inGame = await page.locator('[data-testid="round-active"]').isVisible();
    if (inGame) return; // already transitioned — acceptable
    await expect(page.locator('[data-testid="start-round-btn"]')).toBeDisabled();
  }).toPass({ timeout: 5_000 });
});

// ---------------------------------------------------------------------------
// 7. Leave room → room removed from lobby when no players remain
// ---------------------------------------------------------------------------

test('room disappears from lobby after last player leaves', async ({ browser }: { browser: Browser }) => {
  const ctx1: BrowserContext = await browser.newContext();
  const ctx2: BrowserContext = await browser.newContext();
  const p1: Page = await ctx1.newPage();
  const p2: Page = await ctx2.newPage();

  try {
    await enterName(p1, 'LonelyBot');
    const roomCode = await createRoom(p1, 'Lonely Room');

    // Confirm room appears in lobby
    await p2.goto('/');
    await waitForRooms(p2);
    await expect(p2.locator('.room-card', { hasText: roomCode }).first()).toBeVisible();

    // p1 leaves the room
    await p1.click('[data-testid="leave-btn"]');

    // Server has EMPTY_ROOM_TTL_MS=5s in TEST_MODE — poll lobby until room is gone
    await expect(async () => {
      await p2.reload();
      await expect(p2.locator('.room-card', { hasText: roomCode }).first()).not.toBeVisible();
    }).toPass({ timeout: 15_000, intervals: [2_000] });
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

// ---------------------------------------------------------------------------
// 8. Skip and Buy buttons are visible during an active turn (items 3 & 4)
// ---------------------------------------------------------------------------

test('skip and buy buttons are visible during active turn', async ({ page }) => {
  await enterName(page, 'TurnUIBot');
  await createRoom(page, 'Turn UI Test');
  await startRound(page);

  // Wait for the active game screen
  await expect(page.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });

  // Wait for a turn to start (turn:started emits turn UI)
  await expect(page.locator('[data-testid="skip-btn"]')).toBeVisible({ timeout: 8_000 });
  await expect(page.locator('[data-testid="buy-btn"]')).toBeVisible({ timeout: 8_000 });

  // Original mode starts with 2 tokens: skip (costs 1) enabled, buy (costs 3) disabled
  await expect(page.locator('[data-testid="skip-btn"]')).toBeEnabled();
  await expect(page.locator('[data-testid="buy-btn"]')).toBeDisabled();
});

// ---------------------------------------------------------------------------
// 9. Non-active player sees active timeline and placement (spectator view)
// ---------------------------------------------------------------------------

test('joiner sees host timeline and placement during challenge', async ({ browser }: { browser: Browser }) => {
  test.setTimeout(120_000);

  const ctx1: BrowserContext = await browser.newContext();
  const ctx2: BrowserContext = await browser.newContext();
  const p1: Page = await ctx1.newPage();
  const p2: Page = await ctx2.newPage();

  try {
    await enterName(p1, 'HostWatch');
    const roomTopic = await createRoom(p1, 'Watch Timeline Test');
    await enterName(p2, 'JoinerWatch');
    await joinRoomByClick(p2, roomTopic);
    await startRound(p1);

    await expect(p1.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });
    await expect(p2.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });

    // First player is random (oldest starting card) — if joiner goes first, finish their turn so host can act
    await expect(p2.locator('[data-testid="timeline-gap-0"]').or(p2.locator('[data-testid="watch-timeline"]'))).toBeVisible({
      timeout: 8_000,
    });
    if (await p2.locator('[data-testid="sidebar-turn-status"]').getByText(/du bist dran/i).isVisible()) {
      await p2.click('[data-testid="timeline-gap-0"]');
      await p2.click('button:has-text("PLATZ BESTÄTIGEN")');
    }

    await expect(p1.locator('[data-testid="sidebar-turn-status"]')).toContainText(/du bist dran/i, { timeout: 20_000 });
    await expect(p2.locator('[data-testid="watch-timeline"]')).toBeVisible({ timeout: 90_000 });
    await expect(p2.locator('[data-testid="watch-timeline"]')).toContainText('ZEITSTRAHL VON HOSTWATCH');
    await expect(p2.locator('[data-testid="my-timeline-disabled"]')).toBeVisible();

    await expect(p1.locator('[data-testid="timeline-gap-0"]')).toBeVisible({ timeout: 8_000 });
    await p1.click('[data-testid="timeline-gap-0"]');
    await p1.click('button:has-text("PLATZ BESTÄTIGEN")');

    await expect(p2.locator('[data-testid="watch-timeline"] .timeline-card.face-down')).toBeVisible({
      timeout: 8_000,
    });
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

// ---------------------------------------------------------------------------
// 9b. Mid-round joiner spectates active timeline and hears current turn
// ---------------------------------------------------------------------------

test('mid-round joiner sees active timeline and now playing', async ({ browser }: { browser: Browser }) => {
  test.setTimeout(120_000);

  const ctx1: BrowserContext = await browser.newContext();
  const ctx2: BrowserContext = await browser.newContext();
  const p1: Page = await ctx1.newPage();
  const p2: Page = await ctx2.newPage();

  try {
    await enterName(p1, 'HostSpec');
    const roomTopic = await createRoom(p1, 'Mid Spectate Test');
    await startRound(p1);

    await expect(p1.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });

    await enterName(p2, 'LateSpec');
    await spectateActiveRoom(p2, roomTopic);

    await expect(p2.locator('[data-testid="watch-timeline"]')).toBeVisible({ timeout: 15_000 });
    await expect(p2.locator('[data-testid="watch-timeline"]')).toContainText('ZEITSTRAHL VON HOSTSPEC');
    await expect(p2.locator('[data-testid="now-playing-status"]')).toBeVisible({ timeout: 15_000 });
    await expect(p2.locator('.now-playing .song-title')).toHaveCount(0);
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

// ---------------------------------------------------------------------------
// 10. Name song panel visible and submittable during active turn (item 3)
// ---------------------------------------------------------------------------

test('name song panel is visible and inputs work during active turn', async ({ page }) => {
  await enterName(page, 'NameSongBot');
  await createRoom(page, 'Name Song Test');
  await startRound(page);

  await expect(page.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });

  // Wait for name song inputs
  await expect(page.locator('[data-testid="name-song-title"]')).toBeVisible({ timeout: 8_000 });
  await expect(page.locator('[data-testid="name-song-artist"]')).toBeVisible({ timeout: 8_000 });

  // Submit button is disabled when inputs are empty
  await expect(page.locator('[data-testid="name-song-submit"]')).toBeDisabled();

  // Filling both inputs enables the submit button
  await page.fill('[data-testid="name-song-title"]', 'Some Title');
  await page.fill('[data-testid="name-song-artist"]', 'Some Artist');
  await expect(page.locator('[data-testid="name-song-submit"]')).toBeEnabled();
});

// ---------------------------------------------------------------------------
// 11. Disconnected player's turn auto-advances after TURN_TIMEOUT (item 6)
// ---------------------------------------------------------------------------

test('disconnected player turn auto-advances after timeout', async ({ browser }: { browser: Browser }) => {
  const ctx1: BrowserContext = await browser.newContext();
  const ctx2: BrowserContext = await browser.newContext();
  const p1: Page = await ctx1.newPage();
  const p2: Page = await ctx2.newPage();

  try {
    // p1 creates room and starts round
    await enterName(p1, 'HostBot');
    const roomCode = await createRoom(p1, 'Disconnect Test');

    // p2 joins by double-clicking the room in the lobby list
    await enterName(p2, 'JoinerBot');
    await joinRoomByClick(p2, roomCode);

    await startRound(p1);

    // Both players should see the active game
    await expect(p1.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });
    await expect(p2.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });

    // Record which player has the first turn and disconnect them
    // p2 sees "Du" when p2 is active, "HostBot" when p1 is active
    const firstActivePlayerEl = p2.locator('.active-player .player-name');
    const firstActiveName = await firstActivePlayerEl.textContent({ timeout: 5_000 });

    // Disconnect the active player; observe from the other
    let observerPage: Page;
    if (firstActiveName?.includes('HostBot')) {
      await ctx1.close(); // p1 (HostBot) is active — disconnect p1, observe from p2
      observerPage = p2;
    } else {
      await ctx2.close(); // p2 (JoinerBot/Du) is active — disconnect p2, observe from p1
      observerPage = p1;
    }

    // TURN_TIMEOUT_MS = 3s in TEST_MODE — after it fires the remaining player becomes active
    // Allow up to 10s for the auto-skip + turn advance to propagate
    await expect(async () => {
      const activeNow = await observerPage.locator('.active-player').isVisible().catch(() => false);
      expect(activeNow).toBe(true);
    }).toPass({ timeout: 10_000, intervals: [1_000] });
  } finally {
    await ctx1.close().catch(() => {});
    await ctx2.close().catch(() => {});
  }
});

// ---------------------------------------------------------------------------
// 12. Mode selector UI — all options visible and selectable (item 1)
// ---------------------------------------------------------------------------

test('mode selector shows all modes and can be changed', async ({ page }) => {
  await enterName(page, 'ModeHost');
  await createRoom(page, 'Mode Test');
  await expect(page.locator('[data-testid="lobby-screen"]')).toBeVisible({ timeout: 8_000 });

  // Mode selector should be visible to the room owner
  await expect(page.locator('[data-testid="mode-selector"]')).toBeVisible();

  // All four modes should be present
  await expect(page.locator('[data-testid="mode-option-original"]')).toBeVisible();
  await expect(page.locator('[data-testid="mode-option-pro"]')).toBeVisible();
  await expect(page.locator('[data-testid="mode-option-expert"]')).toBeVisible();
  await expect(page.locator('[data-testid="mode-option-cooperative"]')).toBeVisible();

  // Selecting a different mode works
  await page.click('[data-testid="mode-option-pro"]');
  await expect(page.locator('[data-testid="mode-option-pro"]')).toHaveClass(/selected/);

  // Cards-to-win and tokens-enabled are visible
  await expect(page.locator('[data-testid="cards-to-win-input"]')).toBeVisible();
  await expect(page.locator('[data-testid="tokens-enabled-toggle"]')).toBeVisible();
});

// ---------------------------------------------------------------------------
// Invite via QR code / ?room= link
// ---------------------------------------------------------------------------

test('creator gets a QR code invite and a guest joins through its link', async ({ browser }: { browser: Browser }) => {
  const ctx1: BrowserContext = await browser.newContext();
  const ctx2: BrowserContext = await browser.newContext();
  const p1: Page = await ctx1.newPage();
  const p2: Page = await ctx2.newPage();

  try {
    await enterName(p1, 'QrHost');
    await p1.click('button:has-text("Raum erstellen")');
    await p1.fill('.modal-box input[type="text"]', 'QR Room');
    await p1.click('.modal-box button:has-text("Erstellen")');

    await expect(p1.locator('[data-testid="invite-modal"] svg')).toBeVisible({ timeout: 8_000 });
    const link = new URL((await p1.locator('[data-testid="invite-url"]').textContent()) ?? '');
    expect(link.searchParams.get('room')).toMatch(/^[A-Z0-9]{4}$/);

    // Same path as the QR code; the host stays on baseURL because the test server only allows that origin
    await p2.goto(`/${link.search}`);
    await expect(p2.locator('[data-testid="invite-banner"]')).toContainText('QR Room');
    await expect(p2.locator('[data-testid="invite-join-btn"]')).toBeDisabled();
    await p2.fill('[data-testid="name-input"]', 'QrGuest');
    await p2.click('[data-testid="invite-join-btn"]');
    await expect(p2.locator('[data-testid="lobby-screen"]')).toContainText('QrHost', { timeout: 8_000 });
    await expect(p2.locator('[data-testid="invite-modal"]')).toBeHidden();

    // The invite can be closed and reopened, and leaving drops the invite from the URL
    await p1.click('[data-testid="invite-close-btn"]');
    await expect(p1.locator('[data-testid="invite-modal"]')).toBeHidden();
    await p1.click('[data-testid="invite-btn"]');
    await expect(p1.locator('[data-testid="invite-modal"]')).toBeVisible();
    await p2.locator('[data-testid="leave-btn"]').first().click();
    await expect(p2.locator('[data-testid="name-input"]')).toBeVisible();
    await expect(p2.locator('[data-testid="invite-banner"]')).toBeHidden();
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

test('invite link to a room that no longer exists says so', async ({ page }) => {
  await page.goto('/?room=0000');
  await expect(page.locator('[data-testid="invite-banner"]')).toContainText('gibt es nicht mehr');
  await expect(page.locator('[data-testid="invite-join-btn"]')).toBeHidden();
});

// ---------------------------------------------------------------------------
// Host watches on a shared screen while the others play on their phones
// ---------------------------------------------------------------------------

test('host starts as spectator and a phone player survives a lost connection', async ({ browser }: { browser: Browser }) => {
  const ctx1: BrowserContext = await browser.newContext();
  const ctx2: BrowserContext = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true });
  const host: Page = await ctx1.newPage();
  const phone: Page = await ctx2.newPage();

  // Lets the test cut the phone's connection, as a locked screen does
  const dropConnection: Array<() => Promise<void>> = [];
  await phone.routeWebSocket(/\/socket\.io\//, (ws) => {
    const server = ws.connectToServer();
    dropConnection.push(async () => { await server.close(); await ws.close(); });
  });

  try {
    await enterName(host, 'TV');
    const roomTopic = await createRoom(host, 'Shared Screen');
    await host.check('[data-testid="owner-spectates-toggle"]');
    await expect(host.locator('[data-testid="start-round-btn"]')).toBeDisabled();

    await enterName(phone, 'PhonePlayer');
    await joinRoomByClick(phone, roomTopic);
    await host.click('[data-testid="start-round-btn"]');

    await expect(host.locator('.spectator-banner')).toContainText('Dieser Bildschirm zeigt das Spiel', { timeout: 8_000 });
    await expect(host.locator('[data-testid="watch-timeline"]')).toContainText('PHONEPLAYER', { timeout: 8_000 });
    await expect(host.locator('.player-item')).toHaveCount(1);
    await expect(host.locator('[data-testid="skip-btn"]')).toBeHidden();
    await expect(phone.locator('[data-testid="timeline-gap-0"]')).toBeVisible({ timeout: 8_000 });

    await expect.poll(() => dropConnection.length).toBeGreaterThan(0);
    await dropConnection[dropConnection.length - 1]();
    await expect(host.locator('.player-disconnected-badge')).toBeVisible();
    await expect(host.locator('.player-disconnected-badge')).toBeHidden({ timeout: 8_000 });

    await phone.locator('[data-testid="timeline-gap-0"]').tap();
    await phone.locator('button:has-text("PLATZ BESTÄTIGEN")').tap();
    await expect(host.locator('[data-testid="flip-reveal"]')).toBeVisible({ timeout: 8_000 });
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

// ---------------------------------------------------------------------------
// The last card is revealed before the win screen
// ---------------------------------------------------------------------------

test('winning card is revealed before the win screen appears', async ({ page }) => {
  await enterName(page, 'Winner');
  await createRoom(page, 'Win Reveal');
  // The starting card already reaches the target, so the first flip ends the round
  await page.fill('[data-testid="cards-to-win-input"]', '1');
  await startRound(page);

  await page.click('[data-testid="timeline-gap-0"]');
  // Watches every frame: the reveal lasts only 300ms in TEST_MODE, which expect() polling can miss
  const reveal = page.waitForSelector('[data-testid="flip-reveal"]', { timeout: 8_000 });
  await page.click('button:has-text("PLATZ BESTÄTIGEN")');
  await reveal;
  await expect(page.locator('.win-screen')).toBeVisible({ timeout: 8_000 });
  await expect(page.locator('.win-history-row')).toHaveCount(1);
});

// ---------------------------------------------------------------------------
// Token penalty for a correct challenge
// ---------------------------------------------------------------------------

test('challenge penalty can be chosen only when it can apply', async ({ page }) => {
  await enterName(page, 'PenaltyHost');
  await createRoom(page, 'Penalty Option');
  const toggle = page.locator('[data-testid="challenge-penalty-toggle"]');

  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.locator('[data-testid="challenge-penalty-hint"]')).toBeVisible();

  await page.uncheck('[data-testid="tokens-enabled-toggle"]');
  await expect(toggle).toBeDisabled();
  await expect(toggle).not.toBeChecked();
  await page.check('[data-testid="tokens-enabled-toggle"]');
  await page.click('[data-testid="mode-option-cooperative"]');
  await expect(toggle).toBeDisabled();
  await page.click('[data-testid="mode-option-original"]');
  await expect(toggle).toBeChecked();
});

// ---------------------------------------------------------------------------
// Any number of cards to win
// ---------------------------------------------------------------------------

test('owner can pick more than 6 cards, up to what the songs allow', async ({ page }) => {
  await enterName(page, 'HighTarget');
  await createRoom(page, 'Long Game');
  const input = page.locator('[data-testid="cards-to-win-input"]');
  const start = page.locator('[data-testid="start-round-btn"]');

  await input.fill('');
  await expect(start).toBeDisabled();
  await input.pressSequentially('5000');
  await expect(input).toHaveValue('5000');
  await start.click();
  await expect(page.locator('.server-error-msg')).toContainText('Karten zum Sieg möglich');
  await start.click();
  await expect(page.locator('.server-error-msg')).toBeVisible();
  await expect(start).toBeEnabled();

  await input.fill('12');
  await start.click();
  await expect(page.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });
  await expect(page.locator('.round-info-val-green')).toHaveText('12 Karten');
});

// ---------------------------------------------------------------------------
// Release-year corrections via CSV
// ---------------------------------------------------------------------------

test('owner exports release years, uploads corrections, and the round uses them', async ({ page }) => {
  await enterName(page, 'YearFixer');
  await createRoom(page, 'Year Corrections');
  await page.fill('[data-testid="playlist-label-input"]', 'rock');
  await page.click('[data-testid="preview-tracks-btn"]');
  await expect(page.locator('[data-testid="track-preview-modal"]')).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('[data-testid="export-years-btn"]'),
  ]);
  const csv = await readFile(await download.path(), 'utf8');
  const trackCount = await page.locator('.track-preview-row').count();
  expect(csv.trim().split('\r\n')).toHaveLength(trackCount + 1);

  const upload = (content: string) =>
    page.setInputFiles('[data-testid="import-years-input"]', {
      name: 'years.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(content),
    });

  await upload('title,artist\nx,y');
  await expect(page.locator('[data-testid="year-import-error"]')).toContainText('track_id');

  await upload(csv.replace(/\d{4}(?=\r\n)/g, '1901'));
  await expect(page.locator('[data-testid="year-import-result"]')).toContainText(
    `${trackCount} Erscheinungsjahre aktualisiert`,
  );
  await expect(page.locator('[data-testid="year-import-error"]')).toBeHidden();
  await expect(page.locator('.track-preview-year', { hasText: '1901' })).toHaveCount(trackCount);

  await page.click('.track-preview-close-btn');
  await page.click('[data-testid="start-round-btn"]');
  await expect(page.locator('[data-testid="round-active"]')).toBeVisible({ timeout: 8_000 });
  await expect(page.locator('[data-testid="round-active"]').getByText('1901').first()).toBeVisible();
});
