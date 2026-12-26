// mx-move.mjs <screen> <end ms> <from-to>... : one frame each 20 ms where something moves, one frame for each wait.
import {chromium} from "playwright";import fs from "node:fs";
const [s,end,...win]=process.argv.slice(2);const D=`/tmp/claude-0/s/300354795813/scratchpad/mix/f-${s}/`;fs.rmSync(D,{recursive:true,force:true});fs.mkdirSync(D,{recursive:true});
const b=await chromium.launch({executablePath:"/opt/pw-browsers/chromium"});const p=await(await b.newContext({viewport:{width:393,height:852},deviceScaleFactor:1.5})).newPage();
await p.goto(`http://127.0.0.1:4310/Maiin/mix.html?s=${s}&t=dark`);await p.locator("#phone > *").first().waitFor();await p.addStyleTag({content:".firebase-emulator-warning{display:none!important}"});await p.evaluate(()=>setT(0));await p.evaluate(()=>Promise.all([document.fonts.ready,...[...document.images].map(i=>i.decode().catch(()=>0))]));await p.waitForTimeout(200);
const t=[0];for(const w of win){const [a,z]=w.split("-").map(Number);for(let x=a;x<=z;x+=20)t.push(x)}
let list="";for(let i=0;i<t.length;i++){await p.evaluate(x=>new Promise(r=>{setT(x);requestAnimationFrame(()=>requestAnimationFrame(r))}),t[i]);const f=D+String(i).padStart(3,"0")+".png";await p.screenshot({path:f});list+=`file '${f}'\nduration ${(((t[i+1]??+end)-t[i])/1000).toFixed(3)}\n`}
fs.writeFileSync(D+"list.txt",list+`file '${D}${String(t.length-1).padStart(3,"0")}.png'\n`);console.log(s,t.length,"frames");await b.close();
