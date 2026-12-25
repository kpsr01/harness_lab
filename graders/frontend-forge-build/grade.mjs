import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const checks=[];
let browser, page, html;
const evaluatorVersion = "frontend-forge-build@1.0.0";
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
 await check("structure","Single heading and semantic sections",async p=>{
 assert.equal(await p.locator("h1").count(),1); assert.match(await p.locator("h1").innerText(),/Signal 24/i);
 for(const sel of ["main","nav","footer","#schedule","#tracks","#prizes","#sponsors","#register"]) assert.ok(await p.locator(sel).first().isVisible());
});
await check("facts","Exact event, timeline, track, prize and supporter facts",async p=>{
 const text=(await p.locator("body").innerText()).replace(/\s+/g," ");
 for(const fact of ["October 10","2027","Hyderabad","Free to attend","Saturday 10:00","Kickoff","Saturday 14:00","Build","Sunday 16:00","Demos","Developer Tools","Climate Tech","Accessible Web","₹50,000","₹25,000","₹15,000","₹10,000","Byte Foundry","Circuit Studio"]) assert.ok(text.toLowerCase().includes(fact.toLowerCase()),"Missing "+fact);
});
await check("navigation","Real section navigation and registration link",async p=>{
 for(const id of ["schedule","tracks","prizes","sponsors","register"]){const link=p.locator(`nav a[href="#${id}"]`).first();assert.ok(await link.isVisible());await link.focus();await p.keyboard.press("Enter");assert.equal(await p.evaluate(()=>location.hash),"#"+id);}
 assert.ok(await p.locator('a[href="#register"]').count()>=2,"Missing prominent registration link");
});
await check("theme","Dark page with readable body contrast",async p=>{
 const rgba=await p.evaluate(()=>{const s=getComputedStyle(document.body);return [s.backgroundColor,s.color]});
 const rgb=s=>(s.match(/[\d.]+/g)||[]).slice(0,3).map(Number);
 const lum=a=>a.map(v=>{const x=v/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 const bg=rgba[0].startsWith("rgba(")&&Number(rgba[0].match(/[\d.]+/g)?.[3])===0?1:lum(rgb(rgba[0])),fg=lum(rgb(rgba[1]));assert.ok(bg<.2,"Dark theme missing");assert.ok((Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05)>=4.5,"Insufficient body contrast");
});
await check("mobile","360px responsive layout and intact controls",async p=>{assert.ok(await p.locator("#email").isVisible());await fit(p,360,"nav a, #email, #track, button, h1");});
await check("tablet","768px responsive layout and intact controls",async p=>{assert.ok(await p.locator("#track").isVisible());await fit(p,768,"nav a, #email, #track, button, h1");});
await check("desktop","1440px responsive layout and intact controls",async p=>{assert.ok(await p.locator("#register").isVisible());await fit(p,1440,"nav a, #email, #track, button, h1");});
await check("registration","Valid simulated registration with real selected track",async p=>{
 assert.equal(await p.locator("#email").count(),1,"Missing email input");assert.equal(await p.locator("#track").count(),1,"Missing track select");assert.ok(await p.locator("#register button").count(),"Missing submit button");await p.locator("#email").fill("trial@example.test");await p.locator("#track").selectOption({label:"Climate Tech"});await p.locator("#register button").click();
 const result=p.locator("#confirmation");assert.ok(await result.isVisible());const text=await result.innerText();assert.ok(text.includes("trial@example.test")&&text.includes("Climate Tech"));assert.ok(await result.getAttribute("role")==="status"||await result.getAttribute("aria-live")==="polite");
});
await check("invalid","Invalid email or missing track cannot confirm",async p=>{
 assert.equal(await p.locator("#email").count(),1,"Missing email input");assert.equal(await p.locator("#track").count(),1,"Missing track select");assert.ok(await p.locator("#register button").count(),"Missing submit button");await p.locator("#email").fill("invalid");await p.locator("#track").selectOption({label:"Developer Tools"});await p.locator("#register button").click();assert.equal((await p.locator("#confirmation").innerText()).trim(),"");
 await p.locator("#email").fill("valid@example.test");assert.ok(await p.locator("#track option").count()>=4);await p.locator("#track").selectOption({index:0});await p.locator("#register button").click();assert.equal((await p.locator("#confirmation").innerText()).trim(),"");
});
await check("accessibility","Labeled inputs, required fields and keyboard focus indicator",async p=>{
 for(const id of ["email","track"]){const field=p.locator("#"+id);assert.equal(await field.count(),1,"Missing "+id);assert.ok(await field.evaluate(el=>!!el.required&&!!(el.labels?.length||el.getAttribute("aria-label")||el.getAttribute("aria-labelledby"))));}
 assert.equal(await p.locator("#email").getAttribute("type"),"email");await p.keyboard.press("Tab");const focused=await p.evaluate(()=>{const e=document.activeElement,s=getComputedStyle(e);return e.tagName!=="BODY"&&(parseFloat(s.outlineWidth)>0&&s.outlineStyle!=="none"||s.boxShadow!=="none")});assert.ok(focused,"Keyboard focus is invisible");
});
} catch(e){checks.length=0;checks.push({id:"grader-error",name:"Independent Chromium grader",category:"ui",passed:false,detail:String(e.message??e).slice(0,300),durationMs:0});}
finally{await browser?.close();}
const totalChecks=checks.length,passedChecks=checks.filter(c=>c.passed).length;
console.log(JSON.stringify({passed:passedChecks===totalChecks,score:passedChecks/totalChecks,totalChecks,passedChecks,evaluatorVersion,summary:`${passedChecks}/${totalChecks} independent Chromium checks passed`,checks}));
