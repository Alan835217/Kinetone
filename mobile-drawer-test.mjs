import { chromium, webkit } from 'playwright';
for(const [name,engine,w,h] of [['small-phone',chromium,320,568],['landscape',chromium,844,390],['iphone',webkit,390,844]]) {
 const b=await engine.launch(); const p=await b.newPage({viewport:{width:w,height:h},hasTouch:true,isMobile:true}); const errors=[]; p.on('pageerror',e=>errors.push(e.message));
 await p.goto('http://127.0.0.1:8000'); await p.click('#mobileMenuButton'); await p.click('#visualizerButton');
 const info=await p.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,panelInDrawer:!!document.querySelector('#dock #visualizerPanel'), navInDrawer:!!document.querySelector('#dock .controls'),visible:!document.querySelector('#visualizerPanel').hidden}));
 await p.click('#vizHide'); await p.click('#appButton'); const modal=await p.isVisible('#appModal'); await p.click('#closeApp');
 await p.click('#zenButton'); await p.click('#mobileMenuClose'); await p.click('#mobileMenuButton'); await p.click('#zenButton'); const zenOff=await p.evaluate(()=>!document.body.classList.contains('zen'));
 console.log(JSON.stringify({name,...info,modal,zenOff,errors})); if(info.overflow>0||!info.panelInDrawer||!info.navInDrawer||!info.visible||!modal||!zenOff||errors.length)process.exitCode=1;
 await b.close();
}
