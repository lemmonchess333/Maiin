// mx-gps.mjs: our Finding GPS screen (weak signal, then after 15 s, then location refused) and clean maps in both themes.
import {browser,ctx,signIn} from "./lib.mjs";
const N="/tmp/claude-0/s/300354795813/scratchpad/mix/now/",A="/home/user/wt-mix/src/mix/assets/",B="http://127.0.0.1:4173/Maiin/";
const theme=t=>`new MutationObserver(()=>{const d=document.documentElement;if(d&&d.classList.contains("dark")!==${t==="dark"})d.classList.toggle("dark",${t==="dark"})}).observe(document,{attributes:true,subtree:true,childList:true,attributeFilter:["class"]})`;
const b=await browser();
async function one(t,opts,f){const c=await ctx(b,{reducedMotion:"reduce",colorScheme:t,...opts});await c.addInitScript(theme(t));await (await signIn(c,B,"season")).close();const p=await c.newPage();p.setDefaultTimeout(9000);try{await f(p,c)}catch(e){console.log(t,String(e).split("\n")[0].slice(0,200));await p.screenshot({path:N+"gps-fail.png"})}await c.close()}
const here={latitude:51.5055,longitude:-.0905};
const clean=p=>p.addStyleTag({content:"body *{visibility:hidden!important} .maplibregl-canvas{visibility:visible!important}"});
const start=async p=>{await p.goto(B+"run");await p.waitForTimeout(6000);await p.getByRole("button",{name:/Start run/}).first().click();await p.waitForTimeout(1500);const d=p.getByRole("dialog").getByRole("button",{name:"Start run"});if(await d.count())await d.last().click();await p.waitForTimeout(7000)};
await Promise.all([
 one("dark",{geolocation:{...here,accuracy:45}},async p=>{await start(p);await p.screenshot({path:N+"gps-wait.png"});await p.waitForTimeout(12000);await p.screenshot({path:N+"gps-wait15.png"})}),
 one("dark",{permissions:[]},async p=>{await start(p);await p.screenshot({path:N+"gps-denied.png"})}),

]);
await b.close();console.log("done");
