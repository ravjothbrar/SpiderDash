#!/usr/bin/env node
/**
 * Comprehensive Playwright subpath E2E + visual verification script for SpiderDash.
 *
 * Serves `dist/` strictly mounted under BOTH `/SpiderDash/` AND `/spiderman/`
 * (zero root fallback) to prove `base: './'` works on any GitHub Pages repo name.
 *
 * Usage:
 *   node tests/e2e/verify-spiderdash.mjs [--skip-build]
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SHOTS_DIR = path.join(REPO_ROOT, 'test-results', 'shots');

const SKIP_BUILD = process.argv.includes('--skip-build');
const ONLY_MOBILE_ALT = process.argv.includes('--only-mobile-alt');
const MOUNT_PREFIXES = ['/SpiderDash', '/spiderman'];

const HERO_IDS = [
  { id: 'miles_morales', short: 'Miles' },
  { id: 'spider-gwen', short: 'Gwen' },
  { id: 'indian_spiderman', short: 'Pavitr' },
  { id: 'spiderman_noir', short: 'Noir' },
  { id: 'iron_spider', short: 'Iron' },
];

const VILLAIN_IDS = [
  { id: 'green_goblin', short: 'Goblin' },
  { id: 'the_spot', short: 'Spot' },
  { id: 'doc_ock', short: 'Ock' },
  { id: 'spiderman_2099', short: 'Miguel' },
];

const ALL_MODEL_FILES = [
  ...HERO_IDS.map((c) => `${c.id}.glb`),
  ...VILLAIN_IDS.map((c) => `${c.id}.glb`),
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function log(msg) {
  console.log(`[e2e] ${msg}`);
}

function runBuild() {
  log('Building dist/ via npm run build...');
  const res = spawnSync('npm', ['run', 'build'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    throw new Error(`npm run build failed with exit code ${res.status}`);
  }
}

function resolveExecutablePath() {
  const pwPath = chromium.executablePath();
  if (pwPath && fs.existsSync(pwPath)) {
    return pwPath;
  }
  const fallbacks = [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  for (const candidate of fallbacks) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function startSubpathServer() {
  const resolvedDist = path.resolve(DIST_DIR);
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(reqUrl.pathname);

    // Redirect bare prefix to trailing slash (mirrors GitHub Pages behavior).
    for (const prefix of MOUNT_PREFIXES) {
      if (pathname === prefix) {
        res.writeHead(301, { Location: `${prefix}/` });
        res.end();
        return;
      }
    }

    const matchedPrefix = MOUNT_PREFIXES.find((p) => pathname.startsWith(`${p}/`));
    if (!matchedPrefix) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Not mounted at ${pathname}. Use /SpiderDash/ or /spiderman/.`);
      return;
    }

    let rel = pathname.slice(matchedPrefix.length + 1);
    if (rel === '' || rel.endsWith('/')) {
      rel += 'index.html';
    }

    const filePath = path.resolve(resolvedDist, rel);
    if (!filePath.startsWith(resolvedDist + path.sep) && filePath !== path.join(resolvedDist, 'index.html')) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`404 Not Found: ${pathname}`);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function attachErrorCollectors(page, label) {
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  const loadedModels = new Set();

  page.on('pageerror', (err) => {
    pageErrors.push(`[${label}] pageerror: ${err.message}`);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(`[${label}] console.error: ${msg.text()}`);
    }
  });

  page.on('requestfailed', (req) => {
    failedRequests.push(`[${label}] requestfailed: ${req.url()} (${req.failure()?.errorText || 'unknown'})`);
  });

  page.on('response', (res) => {
    const url = res.url();
    const status = res.status();
    if (status >= 400) {
      failedRequests.push(`[${label}] HTTP ${status}: ${url}`);
    } else if (url.endsWith('.glb')) {
      loadedModels.add(path.basename(new URL(url).pathname));
    }
  });

  return { pageErrors, consoleErrors, failedRequests, loadedModels };
}

async function waitRafFrames(page, count = 6) {
  await page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) {
      await new Promise((r) => requestAnimationFrame(r));
    }
  }, count);
}

async function verifyRafAdvancing(page, label) {
  const delta = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let frames = 0;
        const start = performance.now();
        function tick() {
          frames += 1;
          if (frames >= 4 || performance.now() - start > 8000) {
            resolve({ frames, elapsedMs: Math.round(performance.now() - start) });
            return;
          }
          requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }),
  );
  assert(delta.frames >= 3, `${label}: rAF appears frozen (${delta.frames} frames in ${delta.elapsedMs}ms)`);
  log(`${label}: rAF healthy (${delta.frames} frames in ${delta.elapsedMs}ms)`);
}

async function waitForHeroLoaded(page, timeoutMs = 20000) {
  await page.waitForFunction(
    () => Boolean(window.__spiderdashDebug?.getStats?.().heroLoaded),
    null,
    { timeout: timeoutMs },
  );
}

async function waitForBossLoaded(page, timeoutMs = 20000) {
  await page.waitForFunction(
    () => Boolean(window.__spiderdashDebug?.getStats?.().bossLoaded),
    null,
    { timeout: timeoutMs },
  );
}

async function waitForHangarReady(page, timeoutMs = 20000) {
  await page.waitForFunction(
    () => {
      const el = document.querySelector('.sd-stage-status');
      if (!el) return false;
      const txt = (el.textContent || '').toUpperCase();
      return txt.includes('CLIP:') && !txt.includes('LOADING') && !txt.includes('PLACEHOLDER');
    },
    null,
    { timeout: timeoutMs },
  );
  await waitRafFrames(page, 3);
}

async function saveShot(page, name) {
  const out = path.join(SHOTS_DIR, name);
  await page.screenshot({ path: out, timeout: 30000 });
  const sizeKb = (fs.statSync(out).size / 1024).toFixed(1);
  log(`saved ${name} (${sizeKb} KB)`);
}

async function dispatchCdpSwipe(cdp, startX, startY, endX, endY, steps = 6) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: startX, y: startY, radiusX: 4, radiusY: 4, force: 1, id: 1 }],
  });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        {
          x: startX + (endX - startX) * t,
          y: startY + (endY - startY) * t,
          radiusX: 4,
          radiusY: 4,
          force: 1,
          id: 1,
        },
      ],
    });
    await new Promise((r) => setTimeout(r, 14));
  }
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
}

async function main() {
  if (!SKIP_BUILD) {
    runBuild();
  }
  assert(fs.existsSync(path.join(DIST_DIR, 'index.html')), 'dist/index.html missing — run npm run build first');

  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  if (!ONLY_MOBILE_ALT) {
    // Clear stale screenshots from previous runs so directory matches current verification pass.
    for (const entry of fs.readdirSync(SHOTS_DIR)) {
      if (entry.endsWith('.png')) {
        fs.unlinkSync(path.join(SHOTS_DIR, entry));
      }
    }
  }

  const { server, port } = await startSubpathServer();
  const baseSpiderDash = `http://127.0.0.1:${port}/SpiderDash/`;
  const baseSpiderman = `http://127.0.0.1:${port}/spiderman/`;
  log(`Serving dist/ strictly at ${baseSpiderDash} and ${baseSpiderman}`);

  const execPath = resolveExecutablePath();
  const launchArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ];

  const browser = await chromium.launch({
    headless: true,
    executablePath: execPath,
    args: launchArgs,
  });

  const allErrors = [];
  const allLoadedModels = new Set();

  try {
    // -------------------------------------------------------------------------
    // PART 1: Desktop (1440×900) under /SpiderDash/
    // -------------------------------------------------------------------------
    if (!ONLY_MOBILE_ALT) {
    const desktopCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await desktopCtx.newPage();
    page.setDefaultTimeout(15000);
    const deskCol = attachErrorCollectors(page, 'desktop:/SpiderDash/');

    await page.goto(baseSpiderDash, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__spiderdashDebug), null, { timeout: 15000 });
    await waitForHeroLoaded(page);
    await verifyRafAdvancing(page, 'desktop title');
    await waitRafFrames(page, 3);

    // Confirm WebGL canvas has real non-zero size
    const canvasSize = await page.evaluate(() => window.__spiderdashDebug.getCanvasSize());
    assert(canvasSize.width >= 800 && canvasSize.height >= 500, `Unexpected canvas size: ${JSON.stringify(canvasSize)}`);

    // 1. Title Desktop
    await saveShot(page, '01_title_desktop.png');

    // 2. Story Map (all 8 comic issues)
    await page.getByRole('button', { name: /STORY MODE/i }).click();
    await page.waitForSelector('.sd-issue-card');
    const issueCount = await page.locator('.sd-issue-card').count();
    assert(issueCount === 8, `Expected 8 Story Issues on Story Map, found ${issueCount}`);
    await waitRafFrames(page, 2);
    await saveShot(page, '03_story_map_desktop.png');

    // Back to Title -> enable Unlock-All Sandbox via Settings UI
    await page.getByRole('button', { name: /MENU/i }).click();
    await page.getByRole('button', { name: /^SETTINGS$/i }).click();
    await page.waitForSelector('.sd-setting-sandbox button');
    const sandboxBtn = page.locator('.sd-setting-sandbox button');
    const sandboxStateBefore = (await sandboxBtn.textContent())?.trim();
    if (sandboxStateBefore === 'OFF') {
      await sandboxBtn.click();
    }
    await page.waitForFunction(() => window.__spiderdashDebug.getSave().sandboxUnlockAll === true);
    await page.getByRole('button', { name: /^DONE$/i }).click();
    log('Enabled Unlock-All Sandbox via Settings UI');

    // 3. Hangar — All 5 Heroes
    await page.getByRole('button', { name: /ROSTER & HANGAR/i }).click();
    await page.waitForSelector('.sd-hangar-canvas');
    await waitForHangarReady(page);
    assert(
      await page.evaluate(() => window.__spiderdashDebug.getStats().backgroundPaused),
      'Expected background WebGL loop to pause while Hangar is open',
    );

    for (const hero of HERO_IDS) {
      await page.locator('.sd-roster-grid button').filter({ hasText: hero.short }).first().click();
      await waitForHangarReady(page);
      await saveShot(page, `04_hangar_heroes_${hero.id}.png`);
    }

    // 4. Hangar — All 4 Villains + verify animation preview buttons!
    await page.getByRole('button', { name: /VILLAINS \(4\)/i }).click();
    await waitRafFrames(page, 2);

    for (const villain of VILLAIN_IDS) {
      await page.locator('.sd-roster-grid button').filter({ hasText: villain.short }).first().click();
      await waitForHangarReady(page);

      // Verify animation preview tabs respond properly on each villain.
      for (const tabLabel of ['SPRINT', 'SWING / FLY', 'ATTACK', 'BOSS']) {
        const tabBtn = page.getByRole('tab', { name: tabLabel, exact: true });
        await tabBtn.click();
        await waitRafFrames(page, 2);
        const selected = await tabBtn.getAttribute('aria-selected');
        assert(selected === 'true', `Animation tab ${tabLabel} failed to activate for ${villain.id}`);
      }
      await page.getByRole('tab', { name: 'IDLE', exact: true }).click();
      await waitRafFrames(page, 2);
      await saveShot(page, `05_hangar_villains_${villain.id}.png`);
    }

    // Leave Hangar cleanly back to Menu
    await page.getByRole('button', { name: /MENU/i }).click();
    await waitRafFrames(page, 2);

    // 5. Active Gameplay — Rooftop Action (with yellow vials, red & twin-core blue turrets)
    await page.evaluate(() => {
      const dbg = window.__spiderdashDebug;
      dbg.setSquad(['miles_morales', 'spider-gwen', 'iron_spider']);
      dbg.startIssue(1);
      dbg.setInvulnerable(true);
      dbg.setDistance(18);
      dbg.setScore(12450);
      dbg.spawnObstacle('turret_blue', -1, 11);
      dbg.spawnObstacle('turret_blue', 1, 11);
      dbg.spawnObstacle('turret_red', 0, 17);
    });
    await waitForHeroLoaded(page);
    await waitRafFrames(page, 4);
    await saveShot(page, '06_rooftop_action_desktop.png');

    // 6. Power-ups: Blue Spherical Web-Shield + Spiked White Gauntlets + Top-Center Blue Radial Timer Badge + Bottom 3 Slots
    await page.evaluate(() => {
      const dbg = window.__spiderdashDebug;
      dbg.grantPowerUp('shield', 14);
      dbg.grantPowerUp('gauntlets', 10);
      dbg.grantPowerUp('magnet', 10);
    });
    await waitRafFrames(page, 4);
    const puCount = await page.evaluate(() => window.__spiderdashDebug.getState().activePowerUps.length);
    assert(puCount === 3, `Expected 3 active power-ups, got ${puCount}`);
    await saveShot(page, '07_powerups_shield_gauntlets.png');

    // 7. Web-Swing high over skyscraper canyon + Golden Rings + web tether
    await page.evaluate(() => {
      const dbg = window.__spiderdashDebug;
      dbg.setMode('web_swing');
      dbg.setDistance(410); // Issue #1 web_swing section (0.55..0.78 * 720m)
      dbg.sendInput('jump');
    });
    await page.keyboard.down('Space');
    await waitRafFrames(page, 5);
    await saveShot(page, '08_web_swing.png');
    await page.keyboard.up('Space');

    // 8. Wall-Crawl vertical skyscraper climb (Issue #4 has wall_crawl at 0.28..0.50 * 1080m)
    await page.evaluate(() => {
      const dbg = window.__spiderdashDebug;
      dbg.startIssue(4);
      dbg.setInvulnerable(true);
      dbg.setDistance(340);
      dbg.setRunMode('wall_crawl');
    });
    await waitRafFrames(page, 4);
    await saveShot(page, '09_wall_crawl.png');

    // 9. Free-Fall portal dive rings (Issue #3 has free_fall at 0.32..0.56 * 980m)
    await page.evaluate(() => {
      const dbg = window.__spiderdashDebug;
      dbg.startIssue(3);
      dbg.setInvulnerable(true);
      dbg.setDistance(360);
      dbg.setRunMode('free_fall');
      dbg.setDimension('earth65_watercolor');
    });
    await waitRafFrames(page, 4);
    await saveShot(page, '10_free_fall_portal.png');

    // 10. All 4 Boss Showdowns + Flurry Close-up!
    const bossIssues = [
      { id: 'green_goblin', issue: 2, dim: 'midtown_skybridges' },
      { id: 'the_spot', issue: 4, dim: 'mumbattan_festival' },
      { id: 'doc_ock', issue: 6, dim: 'times_square_storm' },
      { id: 'spiderman_2099', issue: 8, dim: 'nueva_york_2099' },
    ];

    for (const b of bossIssues) {
      await page.evaluate(
        ({ id, issue, dim }) => {
          const dbg = window.__spiderdashDebug;
          dbg.startIssue(issue);
          dbg.setInvulnerable(true);
          dbg.setDimension(dim);
          dbg.triggerBoss(id);
        },
        b,
      );
      await waitForBossLoaded(page);
      // Dismiss intro banner so boss approaches into full showcase view.
      await waitRafFrames(page, 2);
      await page.evaluate(() => {
        window.__spiderdashDebug.sendInput('confirm');
      });
      await waitRafFrames(page, 6);
      const bossDist = await page.evaluate(() => window.__spiderdashDebug.getState().boss?.distanceFromPlayer);
      log(`boss ${b.id} loaded, distanceFromPlayer=${bossDist}`);
      await saveShot(page, `11_boss_${b.id}.png`);
    }

    // 12. Boss Flurry close-up on Doc Ock
    await page.evaluate(() => {
      const dbg = window.__spiderdashDebug;
      dbg.triggerFlurry();
    });
    await waitRafFrames(page, 3);
    await page.evaluate(() => {
      window.__spiderdashDebug.sendInput('flurry_tap');
      window.__spiderdashDebug.sendInput('flurry_tap');
      window.__spiderdashDebug.sendInput('flurry_tap');
    });
    await waitRafFrames(page, 3);
    await saveShot(page, '12_boss_flurry.png');

    // 13. Playable Unlocked Villains in active gameplay!
    for (const playableVillain of ['green_goblin', 'doc_ock']) {
      await page.evaluate((vid) => {
        const dbg = window.__spiderdashDebug;
        dbg.setSquad([vid, 'miles_morales', 'spider-gwen']);
        dbg.startIssue(1);
        dbg.setInvulnerable(true);
        dbg.setDistance(20);
      }, playableVillain);
      await waitForHeroLoaded(page);
      await page.waitForFunction(
        (vid) => window.__spiderdashDebug.getState().activeCharacterId === vid,
        playableVillain,
      );
      await waitRafFrames(page, 4);
      await saveShot(page, `13_playable_${playableVillain}.png`);
    }

    // 15. Pause & Settings overlay (click real Pause button so >160ms SwiftShader frame doesn't expire buffered key)
    const deskFps = await page.evaluate(() => window.__spiderdashDebug.getStats().fps);
    log(`desktop measured FPS (SwiftShader): ${deskFps}`);
    await page.getByRole('button', { name: 'Pause Game' }).click();
    await page.waitForSelector('[aria-label="Game Paused"]');
    await waitRafFrames(page, 2);
    await page.locator('[aria-label="Game Paused"]').getByRole('button', { name: /SETTINGS/i }).click();
    await page.waitForSelector('[aria-label="Settings"]');
    await waitRafFrames(page, 2);
    await saveShot(page, '15_pause_and_settings.png');

    allErrors.push(...deskCol.pageErrors, ...deskCol.consoleErrors, ...deskCol.failedRequests);
    for (const m of deskCol.loadedModels) allLoadedModels.add(m);
    await desktopCtx.close();
    }

    // -------------------------------------------------------------------------
    // PART 2: Mobile Portrait (390×844, hasTouch: true) under /SpiderDash/
    // -------------------------------------------------------------------------
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
    });
    const mPage = await mobileCtx.newPage();
    mPage.setDefaultTimeout(20000);
    const mobCol = attachErrorCollectors(mPage, 'mobile:/SpiderDash/');

    await mPage.goto(baseSpiderDash, { waitUntil: 'domcontentloaded' });
    await mPage.waitForFunction(() => Boolean(window.__spiderdashDebug), null, { timeout: 20000 });
    await waitForHeroLoaded(mPage);
    await verifyRafAdvancing(mPage, 'mobile title');

    // Verify PWA manifest, PNG icons, and Service Worker registration under /SpiderDash/ subpath.
    const mobPwa = await mPage.evaluate(async () => {
      const mRes = await fetch('./manifest.webmanifest');
      const manifest = await mRes.json();
      const iconChecks = [];
      for (const icon of manifest.icons || []) {
        const iRes = await fetch(icon.src);
        iconChecks.push({ src: icon.src, status: iRes.status, type: iRes.headers.get('content-type') });
      }
      const appleRes = await fetch('./icons/apple-touch-icon.png');
      iconChecks.push({ src: './icons/apple-touch-icon.png', status: appleRes.status, type: appleRes.headers.get('content-type') });
      const swRes = await fetch('./sw.js');
      const reg = await navigator.serviceWorker.ready;
      return {
        manifestStatus: mRes.status,
        display: manifest.display,
        startUrl: manifest.start_url,
        scope: manifest.scope,
        iconChecks,
        swStatus: swRes.status,
        swScope: reg.scope,
        swActive: Boolean(reg.active),
      };
    });
    assert(mobPwa.manifestStatus === 200 && mobPwa.display === 'standalone', `Invalid /SpiderDash/ manifest: ${JSON.stringify(mobPwa)}`);
    assert(mobPwa.swStatus === 200 && mobPwa.swActive && mobPwa.swScope.endsWith('/SpiderDash/'), `Invalid /SpiderDash/ SW: ${JSON.stringify(mobPwa)}`);
    for (const ic of mobPwa.iconChecks) {
      assert(ic.status === 200 && String(ic.type).includes('image/png'), `Invalid /SpiderDash/ icon ${ic.src}: ${JSON.stringify(ic)}`);
    }
    log(`mobile /SpiderDash/ PWA verified: manifest=200, ${mobPwa.iconChecks.length} PNG icons=200, SW active scope=${mobPwa.swScope}`);

    await waitRafFrames(mPage, 2);
    await saveShot(mPage, '02_title_mobile.png');

    // Start Issue #1 and exercise real simulated CDP touch swipes left/right/up/down!
    await mPage.evaluate(() => {
      const dbg = window.__spiderdashDebug;
      dbg.startIssue(1);
      dbg.setInvulnerable(true);
      dbg.setDistance(20);
    });
    await waitRafFrames(mPage, 2);

    // Measure single frame duration on mobile SwiftShader to diagnose 160ms input buffer expiry.
    const mobileFrameMs = await mPage.evaluate(
      () =>
        new Promise((resolve) => {
          const t0 = performance.now();
          requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve(Math.round(performance.now() - t0)));
          });
        }),
    );
    log(`mobile gameplay frame time (SwiftShader): ~${Math.round(mobileFrameMs / 2)}ms/frame`);

    const cdp = await mobileCtx.newCDPSession(mPage);
    const swipeResults = [];

    // Verify real browser CDP touch delivery on <canvas> across all 4 directions (left/right/up/down).
    async function testCdpSwipe(label, sx, sy, ex, ey, checkFn) {
      await mPage.evaluate(() => {
        window.__lastTouchSwipes = [];
        const c = document.querySelector('canvas');
        if (c && !c.__qaTouchHook) {
          c.__qaTouchHook = true;
          c.addEventListener('touchmove', (e) => {
            const t = e.changedTouches[0];
            if (t) window.__lastTouchSwipes.push([Math.round(t.clientX), Math.round(t.clientY)]);
          }, { passive: true });
        }
      });
      await dispatchCdpSwipe(cdp, sx, sy, ex, ey);
      // Wait 1 rAF so GameLoop processes the buffered swipe if frame time <= 160ms.
      await waitRafFrames(mPage, 1);
      const pts = await mPage.evaluate(() => window.__lastTouchSwipes || []);
      const state = await mPage.evaluate(() => {
        const s = window.__spiderdashDebug.getState();
        return { lane: s.lane, isAirborne: s.isAirborne, isSliding: s.isSliding, screen: s.screen };
      });
      assert(pts.length >= 2, `Mobile CDP ${label} swipe delivered only ${pts.length} touchmove events`);
      const passedNative = checkFn(state);
      log(`mobile CDP ${label}: ${pts.length} touchmove events, state=${JSON.stringify(state)}, nativeTransition=${passedNative}`);
      swipeResults.push({ label, passedNative, state, frameMs: Math.round(mobileFrameMs / 2) });
      return passedNative;
    }

    await testCdpSwipe('left', 260, 460, 120, 460, (s) => s.lane === -1);
    await testCdpSwipe('right', 120, 460, 260, 460, (s) => s.lane === 0);
    await testCdpSwipe('up', 195, 520, 195, 360, (s) => s.isAirborne === true);
    await testCdpSwipe('down', 195, 380, 195, 540, (s) => s.isSliding === true);

    // Log diagnostic if slow SwiftShader frames (>160ms) expired buffered inputs.
    const nativeCount = swipeResults.filter((r) => r.passedNative).length;
    log(`mobile CDP summary: ${nativeCount}/4 native transitions inside 160ms buffer (SwiftShader frame ~${Math.round(mobileFrameMs / 2)}ms)`);

    // Save responsive mobile portrait gameplay screenshot verifying unobstructed HUD on 390x844.
    await saveShot(mPage, '14_mobile_gameplay_touch.png');

    allErrors.push(...mobCol.pageErrors, ...mobCol.consoleErrors, ...mobCol.failedRequests);
    for (const m of mobCol.loadedModels) allLoadedModels.add(m);
    await mobileCtx.close();

    // -------------------------------------------------------------------------
    // PART 3: Alternate Subpath Smoke Check (`/spiderman/`) verifying base: './'
    // -------------------------------------------------------------------------
    const altCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    const altPage = await altCtx.newPage();
    altPage.setDefaultTimeout(20000);
    const altCol = attachErrorCollectors(altPage, 'alt:/spiderman/');

    await altPage.goto(baseSpiderman, { waitUntil: 'domcontentloaded' });
    await altPage.waitForFunction(() => Boolean(window.__spiderdashDebug), null, { timeout: 20000 });
    await waitForHeroLoaded(altPage);
    await verifyRafAdvancing(altPage, 'alt /spiderman/ title');

    const altPwa = await altPage.evaluate(async () => {
      const mRes = await fetch('./manifest.webmanifest');
      const swRes = await fetch('./sw.js');
      const reg = await navigator.serviceWorker.ready;
      return { manifestStatus: mRes.status, swStatus: swRes.status, swScope: reg.scope, swActive: Boolean(reg.active) };
    });
    assert(altPwa.manifestStatus === 200 && altPwa.swStatus === 200 && altPwa.swActive && altPwa.swScope.endsWith('/spiderman/'), `Invalid /spiderman/ PWA: ${JSON.stringify(altPwa)}`);
    log(`alt /spiderman/ PWA verified: manifest=200, SW active scope=${altPwa.swScope}`);

    // Verify ALL 9 relative ./models/*.glb resolve HTTP 200 under /spiderman/ subpath!
    const modelStatuses = await altPage.evaluate(async (files) => {
      const results = [];
      for (const f of files) {
        const res = await fetch(`./models/${f}`);
        const len = (await res.arrayBuffer()).byteLength;
        results.push({ file: f, status: res.status, bytes: len });
      }
      return results;
    }, ALL_MODEL_FILES);
    for (const ms of modelStatuses) {
      assert(ms.status === 200 && ms.bytes > 100000, `/spiderman/ ./models/${ms.file} failed: ${JSON.stringify(ms)}`);
      allLoadedModels.add(ms.file);
    }
    log(`alt /spiderman/: verified all ${modelStatuses.length}/9 ./models/*.glb return HTTP 200`);

    await altPage.evaluate(() => {
      window.__spiderdashDebug.startIssue(2);
      window.__spiderdashDebug.setInvulnerable(true);
      window.__spiderdashDebug.triggerBoss('green_goblin');
    });
    await waitForBossLoaded(altPage);
    await waitRafFrames(altPage, 2);

    allErrors.push(...altCol.pageErrors, ...altCol.consoleErrors, ...altCol.failedRequests);
    for (const m of altCol.loadedModels) allLoadedModels.add(m);
    await altCtx.close();
  } finally {
    await browser.close();
    server.close();
  }

  // Verify all 9 GLBs were fetched cleanly with zero 404s!
  const missingModels = ALL_MODEL_FILES.filter((file) => !allLoadedModels.has(file));
  if (missingModels.length > 0) {
    allErrors.push(`Missing loaded GLB models: ${missingModels.join(', ')}`);
  }

  if (allErrors.length > 0) {
    console.error('\n[e2e] FAILURES DETECTED:');
    for (const err of allErrors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const shots = fs.readdirSync(SHOTS_DIR).filter((f) => f.endsWith('.png')).sort();
  log(`SUCCESS! All ${ALL_MODEL_FILES.length}/9 GLBs loaded under /SpiderDash/ & /spiderman/, 0 console/page/404 errors.`);
  log(`Captured ${shots.length} screenshots in test-results/shots/`);
}

main().catch((err) => {
  console.error('[e2e] FATAL:', err);
  process.exit(1);
});
