import { chromium, webkit } from 'playwright';

const DEVICES = [
  ['iPhone SE (phone)',        375,  667, true,  'chromium'],
  ['iPhone 15 Pro (phone)',    393,  852, true,  'webkit'],
  ['Pixel 8 (phone)',          412,  915, true,  'chromium'],
  ['Phone in landscape',       852,  393, true,  'chromium'],
  ['Foldable unfolded',        690,  829, true,  'chromium'],
  ['iPad portrait (tablet)',   820, 1180, true,  'webkit'],
  ['iPad landscape (tablet)', 1180,  820, true,  'webkit'],
  ['MacBook Air (laptop)',    1440,  900, false, 'chromium'],
  ['Windows laptop',          1366,  768, false, 'chromium'],
  ['Desktop monitor',         1920, 1080, false, 'chromium'],
  ['4K TV / kiosk',           3840, 2160, false, 'chromium']
];

const engines = { chromium, webkit };
const browsers = {};
for (const [n, e] of Object.entries(engines)) browsers[n] = await e.launch();

const rows = [];
for (const [label, width, height, touch, engine] of DEVICES) {
  const ctx = await browsers[engine].newContext({
    viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://127.0.0.1:8000/index.html');
  await page.waitForTimeout(700);

  // play the way that device actually would
  if (touch) {
    await page.tap('#stage', { position: { x: Math.round(width * 0.4), y: Math.round(height * 0.25) } });
  } else {
    await page.keyboard.press('a');
  }
  await page.waitForTimeout(250);

  // Phones and narrow tablets now use a side drawer.
  if (width <= 860) { await page.click('#mobileMenuButton'); await page.waitForTimeout(650); }
  // Wider short screens keep the collapsible desktop dock.
  const collapsed = await page.evaluate(() => document.getElementById('dock').classList.contains('is-collapsed'));
  if (collapsed && width > 860) {
    const gripVisible = await page.evaluate(() => {
      const g = document.getElementById('dockToggle').getBoundingClientRect();
      return g.top >= 0 && g.bottom <= window.innerHeight && g.height > 8;
    });
    if (!gripVisible) errs.push('collapsed grip not reachable');
    if (touch) await page.tap('#dockToggle'); else await page.click('#dockToggle');
    await page.waitForTimeout(650);
  }

  // play again so a live shape exists at measurement time
  if (touch && width <= 860) await page.evaluate(() => window.Kinetone.trigger('Q'));
  else if (touch) await page.tap('#stage', { position: { x: Math.round(width * 0.45), y: Math.round(height * 0.2) } });
  else await page.keyboard.press('q');
  await page.waitForTimeout(200);

  const r = await page.evaluate(() => {
    const dock = document.getElementById('dock');
    const key = document.querySelector('.keycap');
    const bar = document.querySelector('.topbar');
    const dr = dock.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    return {
      played: document.querySelector('#noteReadout strong').textContent,
      overflowX: Math.max(dock.scrollWidth - dock.clientWidth, document.body.scrollWidth - window.innerWidth),
      canvasFits: window.Kinetone.renderer.width === window.innerWidth && window.Kinetone.renderer.height === window.innerHeight,
      dockOnScreen: dr.top >= 0 && dr.bottom <= window.innerHeight + 1 && dr.left >= -1 && dr.right <= window.innerWidth + 1,
      chromeNoOverlap: window.innerWidth <= 860 || br.bottom < dr.top,
      keyTarget: Math.round(key.getBoundingClientRect().height),
      offline: window.Kinetone.device.swState,
      shapes: window.Kinetone.renderer.shapes.length
    };
  });
  const pass = r.overflowX === 0 && r.canvasFits && r.dockOnScreen && r.chromeNoOverlap
    && r.played !== 'Ready' && r.shapes > 0 && errs.length === 0 && (!touch || r.keyTarget >= 44);
  rows.push({ device: label, engine, played: r.played, target: r.keyTarget, offline: r.offline, errors: errs.length, pass });
  await ctx.close();
}
for (const b of Object.values(browsers)) await b.close();

const w = Math.max(...rows.map(r => r.device.length));
for (const r of rows) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.device.padEnd(w)}  ${r.engine.padEnd(8)}  played=${r.played.padEnd(14)} tap=${String(r.target).padStart(3)}px  offline=${r.offline.padEnd(7)}  errors=${r.errors}`);
}
console.log(`\n${rows.filter(r => r.pass).length}/${rows.length} device profiles passed`);
