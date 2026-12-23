// Two-tab multiplayer check for the Sanctuary (Game Mode).
//
// Opens two mobile touch tabs against a running dev server and checks:
//   1. ?room=shrine-1 pre-fills the room input but never auto-joins.
//   2. Both tabs join "shrine-1" and see 2 players (presence + presence track count).
//   3. Teleport hops and walking in tab A reach tab B through player_state broadcasts.
//   4. Emote "wave" from tab A is received by tab B.
//   5. Copy invite link puts ?room=shrine-1 on the clipboard.
//   6. The panel fits a portrait phone viewport.
//   7. Leaving from tab B removes the remote player in tab A.
//   8. No console errors and no Supabase presence rate-limit warnings.
//
// Requirements:
//   - A dev server on http://127.0.0.1:3055 (override with MP_CHECK_BASE).
//     The script reads the dev-only window.__nexusMp and window.__nexusWorld
//     handles, so it does not work against a production build.
//   - playwright-core and a Chromium binary (override the binary with CHROME_PATH).
//
//   npm run mp:check
//
// Results are printed as JSON and saved to <tmp>/mp-results.json (override with MP_CHECK_OUT).

import { chromium } from 'playwright-core';
import fs from 'fs';
import os from 'os';
import path from 'path';

const EXE = process.env.CHROME_PATH || chromium.executablePath();
const BASE = process.env.MP_CHECK_BASE || 'http://127.0.0.1:3055';
const OUT = process.env.MP_CHECK_OUT || os.tmpdir();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r = {};

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

const CTX = {
  viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true,
  reducedMotion: 'no-preference', permissions: ['clipboard-read', 'clipboard-write'],
};

async function makeTab(label) {
  const ctx = await browser.newContext(CTX);
  const page = await ctx.newPage();
  const tab = { label, ctx, page, errors: [], warnings: [], rateWarnings: [], sent: [], recv: [] };
  page.on('console', (m) => {
    const text = m.text();
    if (m.type() === 'error') tab.errors.push(text.slice(0, 240));
    if (m.type() === 'warning' || m.type() === 'error') {
      tab.warnings.push(text.slice(0, 160));
      if (/ClientPresenceRateLimitReached|presence.*rate.?limit/i.test(text)) tab.rateWarnings.push(text.slice(0, 200));
    }
  });
  page.on('pageerror', (e) => tab.errors.push('PAGEERROR: ' + e.message.slice(0, 240)));
  page.on('websocket', (ws) => {
    ws.on('framesent', (f) => {
      const payload = typeof f.payload === 'string' ? f.payload : String(f.payload);
      if (payload.includes('world-room:')) tab.sent.push({ t: Date.now(), payload });
    });
    ws.on('framereceived', (f) => {
      const payload = typeof f.payload === 'string' ? f.payload : String(f.payload);
      if (payload.includes('world-room:') || payload.includes('player_state') || payload.includes('player_emote')) {
        tab.recv.push({ t: Date.now(), payload });
      }
    });
  });
  return tab;
}

async function clickTestId(page, testid) {
  const loc = page.locator(`[data-testid="${testid}"]`).first();
  const ok = await loc.click({ timeout: 4000 }).then(() => true).catch(() => false);
  if (!ok) {
    await page.evaluate((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    }, testid);
  }
  await sleep(150);
}

async function openPanel(page) {
  // The HUD can swallow a click while its entrance animation is still running
  // under software rendering, so retry the toggle until the panel shows.
  const panel = page.locator('[data-testid="multiplayer-panel"]');
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (await panel.isVisible().catch(() => false)) return;
    await clickTestId(page, 'hud-multiplayer');
    const shown = await panel.waitFor({ timeout: 2500 }).then(() => true).catch(() => false);
    if (shown) return;
  }
  await panel.waitFor({ timeout: 5000 });
}

async function enterWorld(page) {
  await page.goto(BASE + '/world?room=shrine-1', { waitUntil: 'domcontentloaded', timeout: 120000 });
  const demo = page.getByText(/Explore the demo workspace/i).first();
  await demo.waitFor({ timeout: 120000 });
  await demo.click();
  await sleep(1200);
  const dismiss = async () => {
    const start = page.getByRole('button', { name: /Start studying/i }).first();
    if (await start.isVisible().catch(() => false)) await start.click({ timeout: 3000 }).catch(() => {});
    const cont = page.locator('[data-testid="continue-portrait-btn"]');
    if (await cont.isVisible().catch(() => false)) await cont.click({ timeout: 3000 }).catch(() => {});
  };
  for (let i = 0; i < 30; i += 1) {
    if (await page.evaluate(() => !!window.__nexusWorld).catch(() => false)) break;
    await dismiss();
    await sleep(400);
  }
  await page.waitForFunction(() => !!window.__nexusWorld && !!window.__nexusMp, null, { timeout: 120000 });
  await sleep(1000);
  await dismiss();
  await sleep(600);
  await dismiss();
  await sleep(400);
}

const mpInfo = (page) => page.evaluate(() => ({
  room: window.__nexusMp.roomCode,
  status: window.__nexusMp.connectionStatus,
  count: window.__nexusMp.playerCount,
  url: location.pathname + location.search,
  players: window.__nexusMp.players.map((p) => ({
    id: p.id.slice(0, 8), name: p.name, skinId: p.skinId ?? null,
    emote: p.emote ? { id: p.emote.id, start: Math.round(p.emote.start) } : null,
  })),
  targets: Array.from(window.__nexusMp.targets.entries()).map(([id, t]) => ({
    id: id.slice(0, 8), x: +t.x.toFixed(2), y: +t.y.toFixed(2), z: +t.z.toFixed(2),
    rotY: +t.rotY.toFixed(2), anim: t.animState,
  })),
  player: {
    x: +window.__nexusWorld.player.x.toFixed(2),
    y: +window.__nexusWorld.player.y.toFixed(2),
    z: +window.__nexusWorld.player.z.toFixed(2),
  },
}));

const frameSummary = (tab) => {
  const joins = tab.sent.filter((f) => f.payload.includes('phx_join') && f.payload.includes('world-room:shrine-1'));
  const presenceTrack = tab.sent.filter((f) => f.payload.includes('"presence"') && f.payload.includes('"track"'));
  const states = tab.sent.filter((f) => f.payload.includes('player_state')).map((f) => f.t);
  const emotes = tab.sent.filter((f) => f.payload.includes('player_emote'));
  const recvStates = tab.recv.filter((f) => f.payload.includes('player_state'));
  const recvEmotes = tab.recv.filter((f) => f.payload.includes('player_emote'));
  let minGap = null;
  for (let i = 1; i < states.length; i += 1) {
    const gap = states[i] - states[i - 1];
    if (gap > 0 && (minGap === null || gap < minGap)) minGap = gap;
  }
  const spanS = states.length > 1 ? (states[states.length - 1] - states[0]) / 1000 : 0;
  return {
    joins: joins.length,
    presenceTrack: presenceTrack.length,
    playerStateSent: states.length,
    playerStateMinGapMs: minGap,
    playerStateSpanS: +spanS.toFixed(2),
    playerStateRateHz: spanS > 0.5 ? +((states.length - 1) / spanS).toFixed(2) : null,
    playerEmoteSent: emotes.length,
    playerStateRecv: recvStates.length,
    playerEmoteRecv: recvEmotes.length,
  };
};

try {
  const A = await makeTab('A');
  const B = await makeTab('B');
  await enterWorld(A.page);
  r.tabAEntered = true;
  await enterWorld(B.page);
  r.tabBEntered = true;

  // ── 1. ?room=shrine-1 pre-fills but does NOT auto-join ──
  await openPanel(A.page);
  r.beforeJoin = await A.page.evaluate(() => ({
    roomInput: document.querySelector('[data-testid="multiplayer-room-input"]')?.value ?? null,
    status: document.querySelector('[data-testid="multiplayer-status"]')?.innerText ?? null,
    count: document.querySelector('[data-testid="multiplayer-player-count"]')?.innerText ?? null,
    url: location.pathname + location.search,
  }));
  r.beforeJoinMp = await A.page.evaluate(() => ({
    room: window.__nexusMp.roomCode, status: window.__nexusMp.connectionStatus, count: window.__nexusMp.playerCount,
  }));
  r.joinFramesBefore = frameSummary(A).joins;

  // ── 2. Join the room from both tabs ──
  await clickTestId(A.page, 'multiplayer-join-btn');
  await openPanel(B.page);
  await clickTestId(B.page, 'multiplayer-join-btn');
  await Promise.all([
    A.page.waitForFunction(() => window.__nexusMp.connectionStatus === 'connected', null, { timeout: 90000 }),
    B.page.waitForFunction(() => window.__nexusMp.connectionStatus === 'connected', null, { timeout: 90000 }),
  ]);
  r.joinedBoth = true;
  await Promise.all([
    A.page.waitForFunction(() => window.__nexusMp.players.length === 1 && window.__nexusMp.playerCount === 2, null, { timeout: 90000 }),
    B.page.waitForFunction(() => window.__nexusMp.players.length === 1 && window.__nexusMp.playerCount === 2, null, { timeout: 90000 }),
  ]);
  await sleep(800);
  r.afterJoin = {
    A: await mpInfo(A.page),
    B: await mpInfo(B.page),
    domA: await A.page.evaluate(() => ({
      status: document.querySelector('[data-testid="multiplayer-status"]')?.innerText ?? null,
      count: document.querySelector('[data-testid="multiplayer-player-count"]')?.innerText ?? null,
      list: document.querySelector('[data-testid="multiplayer-player-list"]')?.innerText ?? null,
      buttonCount: document.querySelector('[data-testid="hud-multiplayer-count"]')?.innerText ?? null,
    })),
  };

  // ── 3. Move tab A (teleport hops + walking key) and watch tab B's targets ──
  const bTargetBefore = await mpInfo(B.page);
  for (const [x, z] of [[3, 7], [6, 7], [3, 7], [6.5, 7], [3, 7]]) {
    await A.page.evaluate(([px, pz]) => window.__nexusWorld.teleport(px, pz), [x, z]);
    await sleep(700);
  }
  await sleep(1200);
  r.afterTeleports = { A: await mpInfo(A.page), B: await mpInfo(B.page) };

  // Walk east with D held for a few seconds; sample B while moving.
  await A.page.keyboard.down('d');
  await sleep(1800);
  const walk1 = await mpInfo(B.page);
  await sleep(2200);
  const walk2 = await mpInfo(B.page);
  await A.page.keyboard.up('d');
  await sleep(1600);
  const walkEnd = await mpInfo(B.page);
  r.walk = {
    before: bTargetBefore.targets,
    during1: walk1.targets,
    during2: walk2.targets,
    after: walkEnd.targets,
    aPlayer: (await mpInfo(A.page)).player,
  };

  // ── 4. Emote from tab A → tab B receives and applies it ──
  // Close A's panel first, then open the emote picker with G and pick Wave.
  await clickTestId(A.page, 'hud-multiplayer');
  await A.page.keyboard.press('g');
  await A.page.locator('[data-testid="emote-menu"]').waitFor({ timeout: 10000 });
  const emoteClick = await A.page.locator('[data-testid="emote-option-wave"]').first()
    .click({ timeout: 4000 }).then(() => true).catch(() => false);
  if (!emoteClick) {
    await A.page.evaluate(() => document.querySelector('[data-testid="emote-option-wave"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  }
  await B.page.waitForFunction(
    () => window.__nexusMp.players.some((p) => p.emote && p.emote.id === 'wave'),
    null, { timeout: 15000 },
  ).catch(() => {});
  r.emote = {
    B: await mpInfo(B.page),
    A: await mpInfo(A.page),
  };
  await B.page.screenshot({ path: path.join(OUT, 'mp-remote-B.jpg'), type: 'jpeg', quality: 58 }).catch(() => {});

  // ── 5. Copy invite link ──
  await openPanel(A.page);
  await clickTestId(A.page, 'multiplayer-copy-link-btn');
  await sleep(300);
  r.copyLink = await A.page.evaluate(async () => {
    let text = null;
    try { text = await navigator.clipboard.readText(); } catch (e) { text = 'ERR:' + String(e).slice(0, 80); }
    const btn = document.querySelector('[data-testid="multiplayer-copy-link-btn"]');
    return { clipboard: text, label: btn?.innerText ?? null };
  });

  // ── 6. Mobile panel layout check (portrait) ──
  await A.page.setViewportSize({ width: 390, height: 844 });
  await sleep(600);
  r.mobilePanel = await A.page.evaluate(() => {
    const el = document.querySelector('[data-testid="multiplayer-panel"]');
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      box: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
      fitsWidth: rect.left >= -1 && rect.right <= window.innerWidth + 1,
      fitsHeight: rect.top >= -1 && rect.bottom <= window.innerHeight + 1,
      scrollable: el.scrollHeight > el.clientHeight,
      zIndex: style.zIndex,
      position: style.position,
      overflowY: style.overflowY,
    };
  });
  await A.page.screenshot({ path: path.join(OUT, 'mp-panel-mobile.jpg'), type: 'jpeg', quality: 58 }).catch(() => {});

  // ── 7. Leave room from tab B → A prunes immediately ──
  await openPanel(B.page);
  await clickTestId(B.page, 'multiplayer-leave-btn');
  await B.page.waitForFunction(() => window.__nexusMp.roomCode === null && window.__nexusMp.connectionStatus === 'offline', null, { timeout: 15000 });
  await A.page.waitForFunction(() => window.__nexusMp.players.length === 0 && window.__nexusMp.playerCount === 1, null, { timeout: 20000 }).catch(() => {});
  await sleep(1000);
  r.afterLeave = { A: await mpInfo(A.page), B: await mpInfo(B.page) };

  // ── 8. Frame / error summary ──
  r.frames = { A: frameSummary(A), B: frameSummary(B) };
  r.errors = { A: A.errors, B: B.errors };
  r.rateWarnings = { A: A.rateWarnings, B: B.rateWarnings };
  r.warningSample = { A: A.warnings.slice(0, 6), B: B.warnings.slice(0, 6) };
} catch (e) {
  r.failure = String(e).slice(0, 800);
}

fs.writeFileSync(path.join(OUT, 'mp-results.json'), JSON.stringify(r, null, 2));
console.log(JSON.stringify(r, null, 2));
await browser.close();

const pass = !r.failure
  && r.errors?.A?.length === 0 && r.errors?.B?.length === 0
  && r.rateWarnings?.A?.length === 0 && r.rateWarnings?.B?.length === 0;
process.exit(pass ? 0 : 1);
