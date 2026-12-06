import { chromium } from 'playwright';
const errors = [];
const browser = await chromium.launch({ args: ['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, acceptDownloads: true, permissions: ['clipboard-read','clipboard-write'] });
const page = await ctx.newPage();
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto('http://127.0.0.1:8000/index.html');
await page.waitForTimeout(400);
const log = {};

// letters still play while a slider holds focus
await page.locator('#volumeSlider').focus();
await page.keyboard.press('a');
await page.waitForTimeout(120);
log.playedWhileSliderFocused = await page.evaluate(() => document.querySelector('#noteReadout strong').textContent);
await page.keyboard.press('ArrowRight');
log.volumeAfterArrow = await page.locator('#volumeSlider').inputValue();

// digits switch palette
await page.keyboard.press('5');
log.paletteAfterDigit = await page.textContent('#paletteName');

// record 2 takes then undo
await page.click('#recButton');
for (const k of ['a','s','d','f']) { await page.keyboard.press(k); await page.waitForTimeout(140); }
await page.click('#recButton');
await page.click('#recButton');
for (const k of ['q','w','e']) { await page.keyboard.press(k); await page.waitForTimeout(140); }
await page.click('#recButton');
log.afterTwoTakes = await page.textContent('#loopStatus');
await page.click('#undoButton');
log.afterUndo = await page.textContent('#loopStatus');

// quantize + metronome + bpm
await page.click('#quantizeButton'); await page.click('#metroButton');
await page.click('#bpmUp'); await page.click('#bpmUp');
log.bpm = await page.textContent('#bpmValue');

// demo runs
await page.click('#demoButton');
await page.waitForTimeout(1200);
log.demoShapes = await page.evaluate(() => window.Kinetone.renderer.shapes.length);
await page.click('#demoButton');

// PNG download
const [png] = await Promise.all([ page.waitForEvent('download', { timeout: 8000 }), page.click('#snapshotButton') ]);
log.pngName = png.suggestedFilename();

// audio export
const [audio] = await Promise.all([ page.waitForEvent('download', { timeout: 20000 }), page.click('#exportButton') ]);
log.audioName = audio.suggestedFilename();
const path = await audio.path();
log.audioBytes = (await import('node:fs')).statSync(path).size;

// share
await page.click('#shareButton');
await page.waitForTimeout(300);
log.shareToast = await page.textContent('#toast');
log.clipboard = await page.evaluate(() => navigator.clipboard.readText().catch(() => 'n/a'));

// deep link restores state
const hash = await page.evaluate(() => location.hash);
const page2 = await ctx.newPage();
await page2.goto('http://127.0.0.1:8000/index.html' + hash);
await page2.waitForTimeout(400);
log.restored = await page2.evaluate(() => ({ mode: window.Kinetone.state.mode, palette: window.Kinetone.state.palette, bpm: window.Kinetone.state.bpm, scale: window.Kinetone.state.scale }));
await page2.close();

// clear loop + zen + trails
await page.click('#clearLoopButton');
log.afterClear = await page.textContent('#loopStatus');
await page.keyboard.press('Shift+H');
log.zen = await page.evaluate(() => document.body.classList.contains('zen'));
await page.keyboard.press('Escape');
log.zenAfterEsc = await page.evaluate(() => document.body.classList.contains('zen'));
await page.keyboard.press('Shift+M');
log.modeAfterShiftM = await page.evaluate(() => window.Kinetone.state.mode);

// adaptive quality engages under load
await page.evaluate(() => { window.Kinetone.renderer.frameAvg = 40; window.Kinetone.renderer.frameCount = 74; });
await page.waitForTimeout(300);
log.quality = await page.evaluate(() => window.Kinetone.renderer.quality);

log.errors = errors;
console.log(JSON.stringify(log, null, 1));
await browser.close();
