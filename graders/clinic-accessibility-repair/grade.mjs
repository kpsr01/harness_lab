import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const checks=[];
let browser, page, html;
const evaluatorVersion = "clinic-accessibility-repair@1.0.0";
async function check(id,name,fn,width=1280,height=850) {
  const start=Date.now();
  try{
    await page.goto("about:blank",{waitUntil:"domcontentloaded",timeout:4000});
    await page.setViewportSize({width,height});
    await page.setContent(html,{waitUntil:"domcontentloaded",timeout:4000});
    await fn(page);
    checks.push({id,name,category:"ui",passed:true,detail:"Passed",durationMs:Date.now()-start});
  } catch(e) {
    checks.push({id,name,category:"ui",passed:false,detail:String(e.message??e).slice(0,400),durationMs:Date.now()-start});
  }
}
async function fit(page,width,selector){
 assert.ok(await page.locator(selector).count()>0,"No rendered controls");
 await page.setViewportSize({width,height:850});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Page overflows horizontally");
 const outside=await page.locator(selector).evaluateAll(els=>els.filter(e=>{const r=e.getBoundingClientRect();return r.width<=0||r.left< -1||r.right>innerWidth+1||e.scrollWidth>e.clientWidth+2}).length);
 assert.equal(outside,0,"Visible controls or content are clipped/overflowing");
}
try {
 const {chromium}=await import("playwright");
 browser=await chromium.launch({headless:true,...(process.env.HARNESS_LAB_CHROMIUM_PATH?{executablePath:process.env.HARNESS_LAB_CHROMIUM_PATH}:{})});
 page=await browser.newPage();
 page.setDefaultTimeout(3500);
 await page.route("**/*",route=>route.abort());
 html=await fs.readFile(path.join(process.argv[2],"index.html"),"utf8");
 const service=(p,s)=>p.locator(`[data-service="${s}"]`);
const slots=async p=>p.locator("[data-time]").evaluateAll(nodes=>nodes.map(n=>n.dataset.time));
const book=p=>p.locator("#book");
async function pick(p,s,t){assert.equal(await service(p,s).count(),1,"Missing service control");await service(p,s).click();const slot=p.locator(`[data-time="${t}"]`);assert.equal(await slot.count(),1,"Missing expected service slot "+t);await slot.click();}
async function confirm(p,s,t,name){await pick(p,s,t);assert.equal(await p.locator("#name").count(),1,"Missing name input");await p.locator("#name").fill(name);assert.equal(await book(p).count(),1,"Missing booking control");await book(p).click();}
await check("mobile","360px service, slot and booking controls fit",async p=>{assert.equal(await p.locator("#book").count(),1);assert.equal(await p.locator("[data-service]").count(),2);await fit(p,360,".panel, [data-service], [data-time], #name, #book")},360);
await check("tablet","768px layout fits without clipping",async p=>{assert.equal(await p.locator("#name").count(),1);assert.equal(await p.locator("[data-time]").count(),2);await fit(p,768,".panel, [data-service], [data-time], #name, #book")},768);
await check("desktop","1440px preserves content and controls",async p=>{await fit(p,1440,".panel, [data-service], [data-time], #name, #book");const text=await p.locator("body").innerText();for(const x of ["Cedar Clinic","General","Dental","₹600","₹850"])assert.ok(text.includes(x));});
await check("slots","Service-switching loads exact distinct slots",async p=>{assert.deepEqual(await slots(p),["09:00","11:30"]);assert.equal(await service(p,"dental").count(),1,"Missing dental service");await service(p,"dental").click();assert.deepEqual(await slots(p),["10:15","15:45"]);await service(p,"general").click();assert.deepEqual(await slots(p),["09:00","11:30"]);});
await check("service-keyboard","Keyboard activation and distinct pressed state",async p=>{
 const dental=service(p,"dental");assert.equal(await dental.count(),1,"Missing dental service");await dental.focus();await p.keyboard.press("Enter");assert.deepEqual(await slots(p),["10:15","15:45"]);assert.equal(await dental.getAttribute("aria-pressed"),"true");assert.equal(await service(p,"general").getAttribute("aria-pressed"),"false");
 assert.notEqual(await dental.evaluate(e=>getComputedStyle(e).backgroundColor),await service(p,"general").evaluate(e=>getComputedStyle(e).backgroundColor));
});
await check("reset","Service change clears selection and prevents stale booking",async p=>{assert.equal(await book(p).count(),1,"Missing booking control");assert.ok(await book(p).isDisabled());await pick(p,"general","11:30");assert.ok(await book(p).isEnabled());await service(p,"dental").click();assert.ok(await book(p).isDisabled());assert.equal(await p.locator('[data-time][aria-pressed="true"]').count(),0);assert.equal((await p.locator("#receipt").textContent()).trim(),"");});
await check("selection","Exactly one keyboard-selectable slot with distinct state",async p=>{await pick(p,"general","09:00");const next=p.locator('[data-time="11:30"]');await next.focus();await p.keyboard.press("Space");assert.equal(await next.getAttribute("aria-pressed"),"true");assert.equal(await p.locator('[data-time][aria-pressed="true"]').count(),1);assert.ok(await next.innerText());});
await check("name","Required labeled name blocks invalid submission",async p=>{const name=p.locator("#name");assert.equal(await name.count(),1,"Missing name input");assert.ok(await name.evaluate(el=>!!el.required&&!!(el.labels?.length||el.getAttribute("aria-label")||el.getAttribute("aria-labelledby"))));await pick(p,"general","09:00");await book(p).click();assert.equal(await p.locator("#confirmation").evaluate(d=>d.open),false);});
await check("receipt","Exact booking receipt after actual interaction",async p=>{await confirm(p,"dental","15:45","Alex Test");const d=p.locator("#confirmation");assert.ok(await d.evaluate(e=>e.matches(":modal")));const text=(await d.innerText()).toLowerCase();for(const x of ["alex test","dental","15:45","₹850"])assert.ok(text.includes(x),"Missing "+x);});
await check("dismiss","Modal closes by Escape and close button, returns focus",async p=>{await confirm(p,"general","11:30","B Test");await p.keyboard.press("Escape");await p.waitForFunction(()=>!document.querySelector("#confirmation").open&&document.activeElement===document.querySelector("#book"),{},{timeout:1500});await book(p).click();await p.locator("#close").click();await p.waitForFunction(()=>!document.querySelector("#confirmation").open&&document.activeElement===document.querySelector("#book"),{},{timeout:1500});});
await check("focus","Keyboard focus indicator and dialog fit at 360px",async p=>{await p.keyboard.press("Tab");assert.ok(await p.evaluate(()=>{const e=document.activeElement,s=getComputedStyle(e);return e.tagName!=="BODY"&&(parseFloat(s.outlineWidth)>0&&s.outlineStyle!=="none"||s.boxShadow!=="none")}));await confirm(p,"general","09:00","C Test");await fit(p,360,"#confirmation,#close");},360);
} catch(e){checks.length=0;checks.push({id:"grader-error",name:"Independent Chromium grader",category:"ui",passed:false,detail:String(e.message??e).slice(0,300),durationMs:0});}
finally{await browser?.close();}
const totalChecks=checks.length,passedChecks=checks.filter(c=>c.passed).length;
console.log(JSON.stringify({passed:passedChecks===totalChecks,score:passedChecks/totalChecks,totalChecks,passedChecks,evaluatorVersion,summary:`${passedChecks}/${totalChecks} independent Chromium checks passed`,checks}));
