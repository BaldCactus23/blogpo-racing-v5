import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const DIST=join(ROOT,'dist');
if(!existsSync(join(DIST,'index.html'))) throw new Error('Run npm run build first');
const SHOTS=join(ROOT,'verification-shots');mkdirSync(SHOTS,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.json':'application/json'};
const server=createServer(async(req,res)=>{try{const raw=req.url==='/'?'/index.html':req.url.split('?')[0];const file=resolve(DIST,'.'+decodeURIComponent(raw));if(file!==DIST&&!file.startsWith(DIST+sep)){res.writeHead(403).end();return;}const data=await readFile(file);res.writeHead(200,{'content-type':mime[extname(file)]||'application/octet-stream'});res.end(data);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,r));
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:360,height:800},deviceScaleFactor:1,hasTouch:true,isMobile:true});
const errors=[],notFound=[];
page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
page.on('pageerror',e=>errors.push(String(e)));
page.on('response',r=>{if(r.status()===404)notFound.push(r.url());});
const debug=()=>page.evaluate(()=>window.__raceDebug?.());
const waitPhase=phase=>page.waitForFunction(p=>window.__raceDebug?.()?.phase===p,phase,{timeout:35000});
const firstChoice=async(key)=>{
 await page.keyboard.down(key);await page.waitForTimeout(430);await page.keyboard.up(key);
 await page.waitForFunction(()=>window.__raceDebug?.()?.events?.some(e=>e.type==='pickup'&&e.racer==='rose'&&e.row===0),null,{timeout:10000});
 return (await debug()).events.find(e=>e.type==='pickup'&&e.racer==='rose'&&e.row===0);
};
const assert=(value,message)=>{if(!value)throw new Error(message);};
const report={browser:'Chromium / Playwright headless',viewports:[],runs:[],errors,notFound};
try{
 await page.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'networkidle'});
 await page.waitForFunction(()=>window.__GAME_READY__===true,null,{timeout:15000});
 report.viewports.push({width:360,height:800,canvas:await page.locator('#game-canvas').evaluate(c=>[c.width,c.height])});
 await page.screenshot({path:join(SHOTS,'mobile-01-title.png')});
 await page.getByRole('button',{name:/Играть/}).click();
 await waitPhase('running');
 await page.waitForFunction(()=>window.__raceDebug?.()?.time>2.4,null,{timeout:8000});
 await page.screenshot({path:join(SHOTS,'mobile-02-before-gift.png')});
 const choice1=await firstChoice('KeyA');
 assert(choice1.prize==='turbo',`Choice 1 expected turbo, got ${choice1.prize}`);
 await page.waitForFunction(()=>window.__raceDebug?.()?.events?.some(e=>e.type==='magnet'&&e.racer==='mint'&&e.target==='gold'),null,{timeout:5000});
 await page.waitForTimeout(700);
 await page.screenshot({path:join(SHOTS,'mobile-03-attack.png')});
 await waitPhase('finished');
 await page.waitForTimeout(2100);
 await page.screenshot({path:join(SHOTS,'mobile-04-finish-choice1.png')});
 const finish1=await debug();
 assert(finish1.events.filter(e=>e.type==='pickup').length===15,'Full race must contain 15 pickups');
 report.runs.push({choice:1,result:finish1.finishResult,events:finish1.events,assets:finish1.assets});
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Повторить раскладку'}).click();
 await waitPhase('running');
 const choice3=await firstChoice('KeyD');
 assert(choice3.prize==='shield',`Choice 3 expected shield, got ${choice3.prize}`);
 report.viewports.push({width:390,height:844,canvas:await page.locator('#game-canvas').evaluate(c=>[c.width,c.height])});
 await page.screenshot({path:join(SHOTS,'mobile-05-choice3-390.png')});
 await waitPhase('finished');
 await page.waitForTimeout(300);
 await page.screenshot({path:join(SHOTS,'mobile-06-finish-choice3.png')});
 const finish2=await debug();
 report.runs.push({choice:3,result:finish2.finishResult,events:finish2.events,assets:finish2.assets});
 assert(finish1.finishResult.seed===finish2.finishResult.seed,'Repeat changed seed');
 assert(finish2.events.filter(e=>e.type==='pickup').length===15,'Second run must contain 15 pickups');
 // Five restart cycles exercise listener/timer cleanup through the real UI.
 for(let i=0;i<5;i++){
  if(i===0) await page.getByRole('button',{name:'Повторить раскладку'}).click();
  else{
   await page.keyboard.press('Escape');await waitPhase('paused');
   await page.getByRole('button',{name:'Начать заново'}).click();
  }
  await waitPhase('running');
  await page.waitForTimeout(120);
 }
 assert((await debug()).activeSessions===1,'More than one race session survived restarts');
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
 await waitPhase('paused');
 // Relative drag and release are checked after a clean repeat at 360 px.
 await page.setViewportSize({width:360,height:800});
 await page.getByRole('button',{name:'Начать заново'}).click();await waitPhase('running');
 const x0=(await debug()).playerX;
 await page.mouse.move(80,620);await page.mouse.down();await page.mouse.move(152,620,{steps:6});await page.mouse.up();
 await page.waitForTimeout(650);
 const x1=(await debug()).playerX;
 assert(x1>x0+.5,`72 px drag did not steer right: ${x0} -> ${x1}`);
 await page.waitForTimeout(400);
 const x2=(await debug()).playerX;
 assert(Math.abs(x2-x1)<.12,'Release recentred the car instead of preserving position');
 report.input={dragStartX:x0,after72px:x1,afterRelease:x2};
 // Real touch events: a second finger must not steer, cancellation releases capture.
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:50,y:600,id:0}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:60,y:600,id:0}]});
 await page.waitForTimeout(100);
 const beforeSecond=(await debug()).playerTargetX;
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:60,y:600,id:0},{x:300,y:600,id:1}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:60,y:600,id:0},{x:200,y:600,id:1}]});
 await page.waitForTimeout(100);
 const afterSecond=(await debug()).playerTargetX;
 assert(Math.abs(afterSecond-beforeSecond)<.001,'Additional finger changed steering');
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:80,y:600,id:0}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:100,y:600,id:0}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
 await page.waitForTimeout(100);
 const afterCancel=(await debug()).playerTargetX;
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:80,y:600,id:0}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:60,y:600,id:0}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await page.waitForTimeout(100);
 const afterNewTouch=(await debug()).playerTargetX;
 assert(afterNewTouch<afterCancel-.4,'Touch cancellation did not release the next gesture cleanly');
 await page.keyboard.down('KeyD');await page.waitForTimeout(1100);await page.keyboard.up('KeyD');
 await page.mouse.move(100,600);await page.mouse.down();await page.mouse.move(180,600);await page.mouse.up();
 await page.mouse.move(100,600);await page.mouse.down();await page.mouse.move(28,600,{steps:5});await page.mouse.up();
 await page.waitForTimeout(100);
 const afterEdgeReverse=(await debug()).playerTargetX;
 assert(afterEdgeReverse<2,'Excess drag accumulated at the road edge');
 Object.assign(report.input,{beforeSecond,afterSecond,afterCancel,afterNewTouch,afterEdgeReverse});
 assert(errors.length===0,`Console errors: ${errors.join('; ')}`);
 assert(notFound.length===0,`404 responses: ${notFound.join('; ')}`);
 await writeFile(join(ROOT,'verification-report.json'),JSON.stringify(report,null,2));
 console.log('RACE VERIFY OK',JSON.stringify({runs:report.runs.map(r=>({choice:r.choice,place:r.result.place,time:r.result.time,gap:r.result.gap})),viewports:report.viewports,input:report.input,assets:finish2.assets}));
}catch(error){
 await writeFile(join(ROOT,'verification-report.json'),JSON.stringify({...report,failure:String(error),last:await debug().catch(()=>null)},null,2));
 await page.screenshot({path:join(SHOTS,'failure.png')}).catch(()=>{});
 throw error;
}finally{await browser.close();server.close();}
