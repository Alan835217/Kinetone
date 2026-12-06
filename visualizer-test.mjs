import { chromium, webkit } from 'playwright';
import { writeFileSync } from 'node:fs';
// A synthetic clip with repeating bass bursts, so reactions can be checked deterministically.
const rate=44100, seconds=6, n=rate*seconds;
const bytes=Buffer.alloc(44+n*2); bytes.write('RIFF',0); bytes.writeUInt32LE(36+n*2,4); bytes.write('WAVEfmt ',8); bytes.writeUInt32LE(16,16); bytes.writeUInt16LE(1,20); bytes.writeUInt16LE(1,22); bytes.writeUInt32LE(rate,24); bytes.writeUInt32LE(rate*2,28); bytes.writeUInt16LE(2,32); bytes.writeUInt16LE(16,34); bytes.write('data',36); bytes.writeUInt32LE(n*2,40);
for(let i=0;i<n;i++){const t=i/rate, phase=t%0.5; const amp=phase<0.25 ? 0.7 : 0.02; bytes.writeInt16LE(Math.round(32767*amp*Math.sin(2*Math.PI*110*t)),44+i*2);}
writeFileSync('/tmp/kinetone-viz-test.wav',bytes);
for(const [name,engine] of Object.entries({chromium,webkit})) {
 const b=await engine.launch(); const p=await b.newPage({viewport:{width:name==='webkit'?390:1280,height:name==='webkit'?844:800},hasTouch:name==='webkit'}); const errors=[]; p.on('pageerror',e=>errors.push(e.message));
 await p.goto('http://127.0.0.1:8000'); if(name==='webkit') await p.click('#mobileMenuButton'); await p.click('#visualizerButton'); await p.locator('#vizFile').setInputFiles('/tmp/kinetone-viz-test.wav');
 await p.waitForFunction(()=>window.Kinetone.viz.active);
 await p.evaluate(()=>document.querySelector('#vizAudio').play());
 await p.waitForTimeout(3000);
 const result=await p.evaluate(()=>({active:Kinetone.viz.active, state:Kinetone.viz.context.state, playing:!document.querySelector('#vizAudio').paused, time:document.querySelector('#vizAudio').currentTime, hits:Kinetone.viz.hits, shapes:Kinetone.renderer.shapes.length, gate:Kinetone.sound.outputGate?.gain.value, muted:Kinetone.sound.visualizerMuted, overflow:document.body.scrollWidth-innerWidth, panel:!document.querySelector('#visualizerPanel').hidden}));
 await p.keyboard.press('a');
 const mutedAfterKey=await p.evaluate(()=>Kinetone.sound.visualizerMuted && (!Kinetone.sound.outputGate || Kinetone.sound.outputGate.gain.value===0));
 await p.click('#vizExit');
 const exited=await p.evaluate(()=>!Kinetone.viz.active && !Kinetone.sound.visualizerMuted && document.querySelector('#vizAudio').paused && !Kinetone.viz.url);
 console.log(JSON.stringify({name,...result,mutedAfterKey,exited,errors}));
 if(!result.playing || result.time<1 || result.hits<1 || !result.muted || result.overflow>0 || !mutedAfterKey || !exited || errors.length) process.exitCode=1;
 await b.close();
}
