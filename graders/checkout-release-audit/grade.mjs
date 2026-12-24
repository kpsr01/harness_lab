import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const checks=[],workspace=process.argv[2],reference=await fs.readFile(new URL('./reference.html',import.meta.url),'utf8');
let browser;
async function check(id,name,fn){const start=Date.now();try{await fn();checks.push({id,name,category:'ui',passed:true,detail:'Passed',durationMs:Date.now()-start});}catch(e){checks.push({id,name,category:'ui',passed:false,detail:String(e.message??e).slice(0,500),durationMs:Date.now()-start});}}
async function actual(page){
  return await page.evaluate(()=>{
    window.resetCheckout();
    document.querySelector('#express').click();document.querySelector('#next').click();
    document.querySelector('#coupon').value='STUDIO10';document.querySelector('#apply').click();document.querySelector('#next').click();document.querySelector('#confirm').click();
    const panel=document.querySelector('.panel'),order=document.querySelector('.order'),button=document.querySelector('#reset'),trace=document.querySelector('.confirm-code');
    const result={width:innerWidth,panelWidth:Math.round(panel.getBoundingClientRect().width),orderWidth:Math.round(order.getBoundingClientRect().width),confirmWidth:Math.round(button.getBoundingClientRect().width),horizontalOverflow:document.documentElement.scrollWidth>innerWidth,confirmOverflow:button.getBoundingClientRect().right>panel.getBoundingClientRect().right,traceClipped:trace.scrollWidth>trace.clientWidth,total:document.querySelector('#total').textContent,receipt:document.querySelector('#receipt').textContent};
    window.resetCheckout();return result;
  });
}
function compare(a,b){assert.ok(a&&typeof a==='object','Missing audit entry');
for(const k of Object.keys(b)){if(['panelWidth','orderWidth','confirmWidth'].includes(k)){assert.ok(typeof a[k]==='number'&&Math.abs(a[k]-b[k])<=2,k+': expected ~'+b[k]+', got '+a[k]);}else assert.equal(a[k],b[k],k);}}
async function fresh(width){const page=await browser.newPage({viewport:{width,height:844}});await page.route('**/*',route=>route.abort());await page.setContent(reference.replace('<script src="audit.js"></script>',''),{waitUntil:'domcontentloaded',timeout:5000});return page;}
try{
const {chromium}=await import('playwright');browser=await chromium.launch({headless:true,...(process.env.HARNESS_LAB_CHROMIUM_PATH?{executablePath:process.env.HARNESS_LAB_CHROMIUM_PATH}:{})});
const audit=await fs.readFile(path.join(workspace,'audit.js'),'utf8').catch(()=>null);
const report=await fs.readFile(path.join(workspace,'report.json'),'utf8').then(JSON.parse).catch(()=>null);
for(const width of [360,768,1280]){
 const page=await fresh(width);const expected=await actual(page);await page.close();
 await check('report-'+width,width+'px: measured release report',()=>compare(report?.runs?.find(x=>x?.width===width),expected));
}
for(const width of [360,768,1280,540,1024]){
 await check('audit-'+width,width+'px: reusable checkout audit'+([540,1024].includes(width)?' (unseen)':''),async()=>{
 const page=await fresh(width);try{const expected=await actual(page);assert.ok(audit,'Missing audit.js');await page.addScriptTag({content:audit});const returned=await page.evaluate(()=>window.auditCheckout());compare(returned,expected);assert.ok(await page.locator('#express').isVisible(),'Audit did not reset UI');}finally{await page.close();}
 });
}
await check('complete','Exactly three distinct measured report rows',()=>{assert.ok(Array.isArray(report?.runs));assert.deepEqual(report.runs.map(r=>r.width).sort((a,b)=>a-b),[360,768,1280]);});
}catch(e){checks.length=0;checks.push({id:'grader-error',name:'Independent Chromium verifier',category:'ui',passed:false,detail:'Chromium preview unavailable: '+String(e.message??e).slice(0,300),durationMs:0});}finally{await browser?.close();}
const totalChecks=checks.length,passedChecks=checks.filter(c=>c.passed).length;console.log(JSON.stringify({passed:passedChecks===totalChecks,score:passedChecks/totalChecks,totalChecks,passedChecks,evaluatorVersion:'checkout-audit-grader@1.0.0',summary:passedChecks+'/'+totalChecks+' independent Chromium checks passed',checks}));
