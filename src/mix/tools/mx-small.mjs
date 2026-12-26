// mx-small.mjs Lsmall Wsmall : the 320-point phone, and the size of every plate button.
import {chromium} from "playwright";
const O="/tmp/claude-0/s/300354795813/scratchpad/mix/m/";
const b=await chromium.launch({executablePath:"/opt/pw-browsers/chromium"});
for(const a of process.argv.slice(2)){const [s,w=320,h=693]=a.split(":");const c=await b.newContext({viewport:{width:+w,height:+h},deviceScaleFactor:2,reducedMotion:"reduce"});const p=await c.newPage();p.on("pageerror",e=>console.log("ERR",String(e).slice(0,200)));
await p.goto(`http://127.0.0.1:4310/Maiin/mix.html?s=${s}&t=dark&w=${w}`);await p.locator("#phone > *").first().waitFor();await p.evaluate(()=>Promise.all([document.fonts.ready,...[...document.images].map(i=>i.decode().catch(()=>0))]));await p.addStyleTag({content:".firebase-emulator-warning{display:none!important}"});await p.waitForTimeout(200);
await p.screenshot({path:O+s+"-"+w+".png"});
console.log(s,await p.evaluate(w=>({wide:document.documentElement.scrollWidth,past:[...document.querySelectorAll("#phone *")].filter(e=>{const r=e.getBoundingClientRect();return e.children.length===0&&e.textContent.trim()&&r.width&&r.right>+w+1}).map(e=>e.textContent).slice(0,8),discs:[...document.querySelectorAll("#phone span")].filter(e=>/size-\[46px\]/.test(e.className)).map(e=>{const r=e.getBoundingClientRect();return [e.textContent,Math.round(r.x),Math.round(r.y),r.width]})}),w));await c.close()}
await b.close();
