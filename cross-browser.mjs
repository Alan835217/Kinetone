import { chromium, firefox, webkit } from 'playwright';

const BASE = 'http://127.0.0.1:8000/index.html';
const engines = { chromium, firefox, webkit };
const results = {};

for (const [name, engine] of Object.entries(engines)) {
  const out = { errors: [] };
  let browser;
  try {
    browser = await engine.launch();
  } catch (error) {
    results[name] = { skipped: String(error).split('\n')[0].slice(0, 90) };
    continue;
  }
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  page.on('pageerror', e => out.errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') out.errors.push('console: ' + m.text()); });

  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);

  out.booted = await page.evaluate(() => !!window.Kinetone);
  out.keycaps = await page.locator('.keycap').count();

  // play, switch worlds, palettes
  for (const k of ['a', 'q', 'w', 'e', 'r']) { await page.keyboard.press(k); await page.waitForTimeout(80); }
  out.audioState = await page.evaluate(() => window.Kinetone.sound.context && window.Kinetone.sound.context.state);
  out.shapes = await page.evaluate(() => window.Kinetone.renderer.shapes.length);
  await page.click('[data-set-mode="flux"]');
  await page.waitForTimeout(600);
  out.mode = await page.evaluate(() => window.Kinetone.state.mode);
  await page.keyboard.press('4');
  out.palette = await page.textContent('#paletteName');

  // non-Latin layout via event.code, with nothing else playing
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'अ', code: 'KeyZ', bubbles: true })));
  await page.waitForTimeout(120);
  out.nonLatinKey = await page.textContent('#noteReadout strong');

  // loop record + playback
  await page.click('#recButton');
  for (const k of ['z', 'x', 'c']) { await page.keyboard.press(k); await page.waitForTimeout(150); }
  await page.click('#recButton');
  await page.waitForTimeout(300);
  out.loop = await page.textContent('#loopStatus');

  // app panel + storage
  await page.click('#appButton');
  await page.waitForTimeout(300);
  out.appPanel = await page.isVisible('#appModal');
  out.caps = await page.locator('#capList li').count();
  out.storage = await page.evaluate(() => window.Kinetone.device.storageOK);
  out.sw = await page.evaluate(() => window.Kinetone.device.swState);
  await page.click('#closeApp');

  // export capability (Safari uses audio/mp4, Chrome audio/webm)
  out.canExport = await page.evaluate(() => { window.Kinetone.sound.ensure(); return window.Kinetone.sound.canExport; });

  // layout sanity
  out.overflow = await page.evaluate(() => document.getElementById('dock').scrollWidth - document.getElementById('dock').clientWidth);
  await page.screenshot({ path: `shots/30-${name}.png` });
  await browser.close();
  results[name] = out;
}

console.log(JSON.stringify(results, null, 1));
