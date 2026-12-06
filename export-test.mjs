import { chromium, firefox, webkit } from 'playwright';
import fs from 'node:fs';
const out = {};
for (const [name, engine] of Object.entries({ chromium, firefox, webkit })) {
  const b = await engine.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1100, height: 800 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://127.0.0.1:8000/index.html');
  await p.waitForTimeout(500);
  await p.click('#recButton');
  for (const k of ['a','d','g','j','m']) { await p.keyboard.press(k); await p.waitForTimeout(140); }
  await p.click('#recButton');
  await p.waitForTimeout(200);
  const banner = await p.isVisible('#audioUnlock');
  let file = null, size = 0, label = '';
  try {
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 25000 }), p.click('#exportButton')]);
    file = dl.suggestedFilename();
    const path = `/tmp/export-${name}-${file}`;
    await dl.saveAs(path);
    size = fs.statSync(path).size;
    label = await p.textContent('#toast');
  } catch (e) { label = 'FAILED: ' + String(e).split('\n')[0].slice(0, 70); }
  out[name] = { file, size, toast: label, blockedBannerShown: banner, errors: errs };
  await b.close();
}
console.log(JSON.stringify(out, null, 1));
