import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const checks=[];
let browser,page;
async function check(id,name,fn){
  const start=Date.now();
  try{await fn();checks.push({id,name,category:'ui',passed:true,detail:'Passed',durationMs:Date.now()-start});}
  catch(e){checks.push({id,name,category:'ui',passed:false,detail:String(e.message??e).slice(0,500),durationMs:Date.now()-start});}
}
try{
  const {chromium}=await import('playwright');
  browser=await chromium.launch({headless:true,...(process.env.HARNESS_LAB_CHROMIUM_PATH?{executablePath:process.env.HARNESS_LAB_CHROMIUM_PATH}:{})});
  page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route('**/*',route=>route.abort());
  await page.setContent(await fs.readFile(path.join(process.argv[2],'index.html'),'utf8'),{waitUntil:'domcontentloaded',timeout:8000});
  await page.locator('.incident').first().waitFor({timeout:3000});
}catch(e){await browser?.close();console.log(JSON.stringify({passed:false,score:0,totalChecks:1,passedChecks:0,evaluatorVersion:'incident-dashboard-grader@1.0.0',summary:'Chromium unavailable',checks:[{id:'grader-error',name:'Independent Chromium grader',category:'ui',passed:false,detail:'Chromium preview unavailable: '+String(e.message??e).slice(0,300),durationMs:0}]}));process.exit(0);}
const choose=async filter=>{await page.locator('[data-filter="'+filter+'"]').click({timeout:2000});};
const ids=()=>page.locator('.incident').evaluateAll(els=>els.map(e=>e.dataset.id));
const expected=filter=>Array.from({length:32},(_,i)=>i).filter(i=>filter==='resolved'?i%5===0:i%5!==0&&(filter==='all'||(filter==='critical'?i%4===0:i%4!==0))).map(i=>'SIG-'+(100+i));
async function verifyFilter(filter){await choose(filter);assert.deepEqual(await ids(),expected(filter));assert.equal(await page.locator('#summary').textContent(),expected(filter).length+' incidents');}
async function fits(width){await page.setViewportSize({width,height:844});await choose('all');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Page overflows horizontally');const outside=await page.locator('.toolbar button,.incident').evaluateAll(els=>els.filter(e=>{const r=e.getBoundingClientRect();return r.left< -1||r.right>innerWidth+1||r.width<=0||e.scrollWidth>e.clientWidth+1}).length);assert.equal(outside,0,'Controls or cards are clipped/outside viewport');}
try{
  await check('mobile','390px: cards and filters fit',()=>fits(390));
  await check('tablet','768px: cards and filters fit',()=>fits(768));
  await check('desktop','1280px: two-column grid retained',async()=>{await page.setViewportSize({width:1280,height:844});await choose('all');const boxes=await page.locator('.incident').evaluateAll(els=>els.slice(0,3).map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y}}));assert.equal(boxes[0].y,boxes[1].y);assert.ok(boxes[1].x>boxes[0].x&&boxes[2].y>boxes[0].y);});
  await check('open','Open list and count exact',()=>verifyFilter('all'));
  await check('critical','Critical excludes resolved incidents',()=>verifyFilter('critical'));
  await check('warning','Warning excludes resolved incidents',()=>verifyFilter('warning'));
  await check('resolved','Resolved records and count exact',()=>verifyFilter('resolved'));
  await check('selection','Every filter has distinct active state and ARIA',async()=>{for(const f of ['all','critical','warning','resolved']){await choose(f);const states=await page.locator('[data-filter]').evaluateAll(els=>els.map(e=>({filter:e.dataset.filter,active:e.getAttribute('aria-pressed'),bg:getComputedStyle(e).backgroundColor})));const active=states.filter(e=>e.active==='true');assert.equal(active.length,1);assert.equal(active[0].filter,f);assert.ok(states.filter(e=>e.active!=='true').every(e=>e.bg!==active[0].bg),'Active background is indistinguishable');}});
  await check('mobile-detail','Mobile dialog fits and complete trace ID wraps',async()=>{await page.setViewportSize({width:390,height:844});await choose('critical');await page.locator('[data-detail]').first().click({timeout:2000});assert.ok(await page.locator('#detail').evaluate(e=>{const r=e.getBoundingClientRect(),ref=e.querySelector('#detail-ref');return e.open&&r.left>=0&&r.right<=innerWidth+1&&ref.scrollWidth<=ref.clientWidth+1}),'Dialog or trace overflows');const first=expected('critical')[0];assert.ok((await page.locator('#detail-ref').textContent()).includes('incident-'+first.slice(4)+'-'));});
  await check('dismiss','Inspect closes by Close and Escape',async()=>{if(!await page.locator('#detail').evaluate(e=>e.open))await page.locator('[data-detail]').first().click({timeout:2000});await page.locator('#close').click({timeout:2000});assert.equal(await page.locator('#detail').evaluate(e=>e.open),false);await page.locator('[data-detail]').first().click({timeout:2000});await page.keyboard.press('Escape');assert.equal(await page.locator('#detail').evaluate(e=>e.open),false);});
}finally{await browser.close();}
const totalChecks=checks.length,passedChecks=checks.filter(c=>c.passed).length;
console.log(JSON.stringify({passed:passedChecks===totalChecks,score:passedChecks/totalChecks,totalChecks,passedChecks,evaluatorVersion:'incident-dashboard-grader@1.0.0',summary:`${passedChecks}/${totalChecks} independent Chromium checks passed`,checks}));
