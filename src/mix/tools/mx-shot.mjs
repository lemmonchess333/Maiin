// mx-shot.mjs 74 75:light ... : photographs the mix page.
import {chromium} from "playwright";
const O="/tmp/claude-0/s/300354795813/scratchpad/mix/m/";import fs from "node:fs";fs.mkdirSync(O,{recursive:true});
const b=await chromium.launch({executablePath:"/opt/pw-browsers/chromium"});const c=await b.newContext({viewport:{width:393,height:852},deviceScaleFactor:2,reducedMotion:"reduce"});
const p=await c.newPage();p.on("pageerror",e=>console.log("ERR",String(e).slice(0,300)));
for(const a of process.argv.slice(2)){const [s,t="dark"]=a.split(":");await p.goto(`http://127.0.0.1:4310/Maiin/mix.html?s=${s}&t=${t}`,{waitUntil:"load"});await p.locator("#phone > *").first().waitFor({timeout:30000}).catch(()=>console.log("no",s));await p.evaluate(()=>Promise.all([document.fonts.ready,...[...document.images].map(i=>i.decode().catch(()=>console.log("img",i.src)))]));await p.addStyleTag({content:".firebase-emulator-warning{display:none!important}"});await p.waitForTimeout(250);await p.screenshot({path:O+s+"-"+t+".png"})}
await b.close();
