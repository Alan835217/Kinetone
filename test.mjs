import { chromium } from 'playwright';

const URL = process.env.URL || 'http://127.0.0.1:8000/index.html';
const errors = [];

const browser = await chromium.launch({
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

const fpsProbe = () => page.evaluate(() => new Promise(resolve => {
  let frames = 0; const start = performance.now();
  function tick(){ frames++; if (performance.now()-start < 1200) requestAnimationFrame(tick); else resolve(Math.round(frames/((performance.now()-start)/1000))); }
  requestAnimationFrame(tick);
}));

await page.goto(URL, { waitUntil: 'load' });
await page.waitForTimeout(700);
await page.screenshot({ path: 'shots/01-grid-intro.png' });

// play a handful of keys
for (const k of ['a', 'q', 'w', 'e', 'r', 't', 'y', 'u']) {
  await page.keyboard.press(k);
  await page.waitForTimeout(90);
}
await page.waitForTimeout(200);
await page.screenshot({ path: 'shots/02-grid-playing.png' });

// audio graph sanity
const audio = await page.evaluate(() => {
  const ctxs = window.__probe ? window.__probe() : null;
  return ctxs;
});

const fpsGrid = await fpsProbe();

// palette + scale + sliders
await page.keyboard.press('Space');
await page.waitForTimeout(250);
await page.selectOption('#scaleSelect', 'dorian');
await page.locator('#volumeSlider').fill('60');
await page.locator('#spaceSlider').fill('55');
await page.keyboard.press('3');
await page.waitForTimeout(300);
for (const k of ['z', 'x', 'c', 'v', 'b']) { await page.keyboard.press(k); await page.waitForTimeout(70); }
await page.screenshot({ path: 'shots/03-grid-paper.png' });

// record a loop
await page.keyboard.press('6');
await page.click('#recButton');
for (const k of ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k']) {
  await page.keyboard.press(k);
  await page.waitForTimeout(160);
}
await page.click('#recButton');
await page.waitForTimeout(400);
const loopState = await page.textContent('#loopStatus');
await page.screenshot({ path: 'shots/04-loop.png' });

// switch to flux
await page.click('[data-set-mode="flux"]');
await page.waitForTimeout(900);
for (const k of ['q', 'w', 'e', 'r', 't', 'y']) { await page.keyboard.press(k); await page.waitForTimeout(110); }
await page.waitForTimeout(250);
await page.screenshot({ path: 'shots/05-flux.png' });

await page.keyboard.press('4');
await page.waitForTimeout(500);
for (const k of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) { await page.keyboard.press(k); await page.waitForTimeout(100); }
await page.waitForTimeout(200);
await page.screenshot({ path: 'shots/06-flux-nightlife.png' });

// stress: fill the stage, then measure
for (const k of 'abcdefghijklmnopqrstuvwxyz') { await page.keyboard.press(k); await page.waitForTimeout(25); }
const fpsFluxBusy = await fpsProbe();
await page.screenshot({ path: 'shots/11-flux-stress.png' });
await page.click('[data-set-mode="grid"]');
for (const k of 'abcdefghijklmnopqrstuvwxyz') { await page.keyboard.press(k); await page.waitForTimeout(25); }
const fpsGridBusy = await fpsProbe();
const fps = fpsFluxBusy;

// help modal
await page.click('#helpButton');
await page.waitForTimeout(500);
await page.screenshot({ path: 'shots/07-help.png' });
await page.click('#closeModal');

// zen
await page.click('#zenButton');
await page.waitForTimeout(700);
await page.screenshot({ path: 'shots/08-zen.png' });
await page.click('#zenButton');

// mobile
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
mobile.on('pageerror', e => errors.push('mobile pageerror: ' + e.message));
await mobile.goto(URL, { waitUntil: 'load' });
await mobile.waitForTimeout(500);
await mobile.screenshot({ path: 'shots/09-mobile-grid.png' });
await mobile.tap('#stage', { position: { x: 180, y: 220 } });
await mobile.waitForTimeout(200);
await mobile.tap('[data-set-mode="flux"]');
await mobile.waitForTimeout(600);
await mobile.tap('#stage', { position: { x: 120, y: 180 } });
await mobile.tap('#stage', { position: { x: 260, y: 300 } });
await mobile.waitForTimeout(300);
await mobile.screenshot({ path: 'shots/10-mobile-flux.png' });

// tablet
const tablet = await browser.newPage({ viewport: { width: 1024, height: 768 } });
tablet.on('pageerror', e => errors.push('tablet pageerror: ' + e.message));
await tablet.goto(URL, { waitUntil: 'load' });
await tablet.waitForTimeout(400);
for (const k of ['a','f','j','p','v']) { await tablet.keyboard.press(k); await tablet.waitForTimeout(90); }
await tablet.screenshot({ path: 'shots/12-tablet.png' });
const tabletOverflow = await tablet.evaluate(() => document.getElementById('dock').scrollWidth - document.getElementById('dock').clientWidth);

// mobile expanded loop + overflow check
await mobile.tap('.col-loop .fold');
await mobile.waitForTimeout(300);
await mobile.screenshot({ path: 'shots/13-mobile-loop.png' });
const mobileOverflow = await mobile.evaluate(() => document.getElementById('dock').scrollWidth - document.getElementById('dock').clientWidth);

console.log(JSON.stringify({ tabletOverflow, mobileOverflow },{ loopState, fpsGrid, fpsGridBusy, fpsFluxBusy, errors }, null, 2));
await browser.close();
