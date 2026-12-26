// mx-sync.mjs: our sync banner on Food, with failed, refused and waiting changes, and offline.
import {browser,ctx,signIn} from "./lib.mjs";
const N="/tmp/claude-0/s/300354795813/scratchpad/mix/now/",B="http://127.0.0.1:4173/Maiin/";
const DARK=`new MutationObserver(()=>{const d=document.documentElement;if(d&&!d.classList.contains("dark"))d.classList.add("dark")}).observe(document,{attributes:true,subtree:true,childList:true,attributeFilter:["class"]})`;
const b=await browser();const c=await ctx(b,{reducedMotion:"reduce",colorScheme:"dark"});await c.addInitScript(DARK);await (await signIn(c,B,"season")).close();
const p=await c.newPage();await p.goto(B+"food");await p.waitForTimeout(5500);
const uid=await p.evaluate(()=>new Promise(r=>{const q=indexedDB.open("firebaseLocalStorageDb");q.onsuccess=()=>{const g=q.result.transaction("firebaseLocalStorage").objectStore("firebaseLocalStorage").getAll();g.onsuccess=()=>r(g.result[0]?.value?.uid)};q.onerror=()=>r(null)}));
const put=(items)=>p.evaluate(([uid,items])=>{localStorage.setItem("tropos_offline_queue",JSON.stringify(items.map((x,i)=>({id:"m"+i,uid,docId:"m"+i,data:{},timestamp:Date.now(),durable:true,...x,collectionPath:`users/${uid}/${x.c}`}))));window.dispatchEvent(new Event("storage"))},[uid,items]);
await put([{c:"runs",failed:true},{c:"meals",failed:true,refused:true},{c:"weights"}]);await p.waitForTimeout(700);await p.screenshot({path:N+"sync-fail.png"});
await put([{c:"runs"},{c:"meals"}]);await c.setOffline(true);await p.evaluate(()=>window.dispatchEvent(new Event("offline")));await p.waitForTimeout(900);await p.screenshot({path:N+"sync-off.png"});
await b.close();console.log("done",!!uid);
