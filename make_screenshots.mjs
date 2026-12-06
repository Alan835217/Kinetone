import { chromium } from 'playwright';
import fs from 'node:fs';
fs.mkdirSync('public/screenshots', { recursive: true });
const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });

async function shot(name, viewport, mode, keys, mobile = false) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  await page.goto('http://127.0.0.1:8000/index.html');
  await page.waitForTimeout(500);
  await page.evaluate(m => window.Kinetone.setMode(m, false), mode);
  await page.waitForTimeout(400);
  for (const k of keys) { await page.keyboard.press(k); await page.waitForTimeout(110); }
  await page.waitForTimeout(160);
  await page.evaluate(() => { document.getElementById('toast').classList.remove('is-visible'); });
  const path = `public/screenshots/${name}.png`;
  await page.screenshot({ path });
  await page.close();
  console.log('wrote', path);
}
await shot('desktop', { width: 1440, height: 900 }, 'grid', ['a', 'q', 'w', 'e', 'r', 't']);
await shot('mobile', { width: 390, height: 844 }, 'flux', ['a', 'f', 'j', 'p'], true);
await browser.close();
