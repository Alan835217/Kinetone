import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:8000';
const errors = [];
const log = {};
const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
const page = await ctx.newPage();
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('requestfailed', r => errors.push('requestfailed: ' + r.url() + ' ' + (r.failure()?.errorText || '')));

await page.goto(BASE + '/index.html');
await page.waitForTimeout(1200);

// ---- manifest ----
const manifest = await page.evaluate(async () => {
  const res = await fetch('./manifest.webmanifest');
  const json = await res.json();
  const icons = await Promise.all(json.icons.map(async i => ({ src: i.src, ok: (await fetch(i.src)).ok, sizes: i.sizes })));
  return { name: json.name, display: json.display, start_url: json.start_url, icons, shortcuts: json.shortcuts.length };
});
log.manifest = manifest;

// ---- service worker + offline ----
await page.waitForTimeout(1500);
log.swState = await page.evaluate(() => window.Kinetone.device.swState);
log.swController = await page.evaluate(() => !!navigator.serviceWorker.controller);
const cached = await page.evaluate(async () => {
  const keys = await caches.keys();
  const cache = await caches.open(keys[0]);
  return (await cache.keys()).map(r => new URL(r.url).pathname);
});
log.cached = cached;

await ctx.setOffline(true);
await page.reload({ waitUntil: 'load' }).catch(e => errors.push('offline reload: ' + e.message));
await page.waitForTimeout(700);
log.offlineLoaded = await page.evaluate(() => !!window.Kinetone && document.querySelectorAll('.keycap').length);
await page.keyboard.press('q');
await page.waitForTimeout(200);
log.offlinePlays = await page.textContent('#noteReadout strong');
await ctx.setOffline(false);
await page.waitForTimeout(400);

// ---- app modal ----
await page.click('#appButton');
await page.waitForTimeout(400);
log.appModalOpen = await page.isVisible('#appModal');
log.installHelp = (await page.textContent('#installHelp')).slice(0, 60);
log.offlineStatus = await page.textContent('#offlineStatus');
log.capRows = await page.locator('#capList li').count();
log.deviceInfo = await page.textContent('#deviceInfo');
await page.screenshot({ path: 'shots/20-app-modal.png' });

// ---- quality override ----
await page.selectOption('#qualitySelect', 'lean');
log.qualityLean = await page.evaluate(() => [window.Kinetone.renderer.qualityMode, window.Kinetone.renderer.quality]);
await page.selectOption('#qualitySelect', 'high');
log.qualityHigh = await page.evaluate(() => [window.Kinetone.renderer.qualityMode, window.Kinetone.renderer.quality]);
await page.selectOption('#qualitySelect', 'auto');

// ---- loop library: save, persist across reload, load ----
await page.click('#closeApp');
await page.click('#recButton');
for (const k of ['a', 's', 'd', 'f', 'g']) { await page.keyboard.press(k); await page.waitForTimeout(130); }
await page.click('#recButton');
await page.click('#appButton');
await page.fill('#loopName', 'Test riff');
await page.click('#saveLoopButton');
await page.waitForTimeout(300);
log.libraryRows = await page.locator('#libraryList li').count();
log.libraryName = await page.textContent('#libraryList .lib-name');

const [exported] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('#exportLibraryButton')]);
log.exportName = exported.suggestedFilename();

await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(900);
log.settingsPersisted = await page.evaluate(() => ({ mode: window.Kinetone.state.mode, quality: window.Kinetone.state.quality }));
await page.click('#appButton');
await page.waitForTimeout(300);
log.libraryAfterReload = await page.locator('#libraryList li').count();
await page.click('#libraryList [data-load]');
await page.waitForTimeout(500);
log.loadedLoop = await page.textContent('#loopStatus');
log.modalClosedAfterLoad = await page.isHidden('#appModal');

// ---- non-Latin keyboard layout: event.code must still play ----
await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'अ', code: 'KeyQ', bubbles: true }));
});
await page.waitForTimeout(150);
log.nonLatinKey = await page.textContent('#noteReadout strong');

// ---- gamepad + midi capability surface ----
log.caps = await page.evaluate(() => {
  const c = window.Kinetone.device.caps;
  return { gamepad: c.gamepad, midi: c.midi, wakeLock: c.wakeLock, share: c.share, serviceWorker: c.serviceWorker, storage: window.Kinetone.device.storageOK };
});

// ---- device matrices ----
async function matrix(label, viewport, extra = {}) {
  const p = await ctx.newPage();
  Object.assign(p, {});
  await p.setViewportSize(viewport);
  await p.goto(BASE + '/index.html');
  await p.waitForTimeout(600);
  for (const k of ['a', 'f', 'j']) { await p.keyboard.press(k); await p.waitForTimeout(70); }
  const m = await p.evaluate(() => {
    const dock = document.getElementById('dock');
    const bar = document.querySelector('.topbar');
    return {
      dockOverflowX: dock.scrollWidth - dock.clientWidth,
      bodyOverflowX: document.body.scrollWidth - window.innerWidth,
      topbarHeight: Math.round(bar.getBoundingClientRect().height),
      dockTop: Math.round(dock.getBoundingClientRect().top),
      collapsed: dock.classList.contains('is-collapsed'),
      canvas: [window.Kinetone.renderer.width, window.Kinetone.renderer.height]
    };
  });
  await p.screenshot({ path: `shots/21-${label}.png` });
  log['matrix_' + label] = m;
  await p.close();
}
await matrix('phone-landscape', { width: 844, height: 390 });
await matrix('tablet-portrait', { width: 820, height: 1180 });
await matrix('tv-4k', { width: 2560, height: 1440 });
await matrix('small-phone', { width: 320, height: 568 });

log.errors = errors;
console.log(JSON.stringify(log, null, 1));
await browser.close();
