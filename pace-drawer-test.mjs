import { chromium } from 'playwright';
import fs from 'node:fs';
const rate=44100, n=rate*10, b=Buffer.alloc(44+n*2);
b.write('RIFF',0); b.writeUInt32LE(36+n*2,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22); b.writeUInt32LE(rate,24); b.writeUInt32LE(rate*2,28); b.writeUInt16LE(2,32); b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(n*2,40);
for(let i=0;i<n;i++){let t=i/rate, period=t<5?0.5:0.2, phase=t%period, amp=phase<0.065?0.8:0; b.writeInt16LE(Math.round(32767*amp*Math.sin(2*Math.PI*400*t)),44+2*i)}
fs.writeFileSync('/tmp/pace.wav',b);
const browser=await chromium.launch(); const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}); const errors=[]; page.on('pageerror', e=>errors.push(e.message));
await page.goto('http://127.0.0.1:8000');
let initially=await page.evaluate(()=>({visible:getComputedStyle(document.querySelector('#dock')).visibility, inert:document.querySelector('#dock').inert, overflow:document.body.scrollWidth-innerWidth}));
await page.click('#mobileMenuButton');
let opened=await page.evaluate(()=>({expanded:document.querySelector('#mobileMenuButton').getAttribute('aria-expanded'), nav:document.querySelector('#dock .controls')!==null, box:document.querySelector('#dock').getBoundingClientRect().width, scroll:document.querySelector('#dock').scrollHeight>document.querySelector('#dock').clientHeight}));
await page.click('#visualizerButton'); await page.locator('#vizFile').setInputFiles('/tmp/pace.wav');
await page.evaluate(()=>document.querySelector('#vizAudio').play());
await page.waitForTimeout(4200); const slow=await page.evaluate(()=>Kinetone.viz.hits); await page.waitForTimeout(4400); const fast=(await page.evaluate(()=>Kinetone.viz.hits))-slow;

await page.click('#mobileMenuClose'); const closed=await page.evaluate(()=>({inert:document.querySelector('#dock').inert, playing:!document.querySelector('#vizAudio').paused}));
await page.setViewportSize({width:1280,height:800}); await page.waitForTimeout(250); const restored=await page.evaluate(()=>document.querySelector('.topbar .controls')!==null && !document.querySelector('#dock').inert);
console.log(JSON.stringify({initially,opened,slow,fast,closed,restored,errors}));
if(initially.visible!=='hidden'||!initially.inert||initially.overflow>0||opened.expanded!=='true'||!opened.nav||!closed.inert||!closed.playing||!restored||slow<2||fast<=slow||errors.length) process.exitCode=1;
await browser.close();
