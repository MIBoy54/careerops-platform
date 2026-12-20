import {spawn} from 'node:child_process'
import {fixture} from './fixture.mjs'
import {refresh} from '../src/followUpStore.js'
import {processFeedback} from '../employerFeedback.js'
import mysql from 'mysql2/promise'
const cfg=fixture()
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const base='http://127.0.0.1:4197'
const child=spawn(process.execPath,['insights-dev/server.mjs'],{env:{...process.env,INSIGHTS_PORT:'4197',INSIGHTS_TEST:'1',INSIGHTS_INTEGRATED:'1',APP_ENV:'dev'},stdio:['ignore','pipe','inherit']})
let browser
try{
 const key=await new Promise((resolve,reject)=>{
  child.stdout.on('data',b=>{const m=String(b).match(/login code ([a-f0-9]+)/);if(m)resolve(m[1])})
  child.on('exit',()=>reject(Error('DEV server stopped')))
 })
 browser=await chromium.launch()
 const p=await browser.newPage()
 const errors=[]
 p.on('request',r=>{if(r.url().includes('api/'))console.log('>',r.url().split('?')[0])})
 p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
 p.on('response',r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname)})
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,120))})
 p.setDefaultTimeout(5000)
 await p.addInitScript(()=>Object.defineProperty(navigator,'webdriver',{get:()=>false}))
 await p.goto(base+'/demo')
 await p.getByText('Allow',{exact:true}).click()
 await p.getByText('Explore Dashboard →').click()
 const open=async id=>{
 await p.locator('.sidebar summary').click()
 await p.locator('[data-target="'+id+'"]').click()
 await p.locator('#'+id+'.active-section').waitFor()
 }
 await p.locator('#dashboardSection.active-section').waitFor()
 await p.locator('.dashTabs').first().waitFor()
 assert.equal(await p.locator('[data-target=telemetrySection]').count(),0)
 await open('contactFormSection')
 assert.ok(await p.locator('#contactForm [type=submit]').isDisabled())
 await open('talentDirectory')
 await p.getByText('Taylor Example',{exact:true}).waitFor()
 assert.equal(await p.getByText('Private Example').count(),0)
 const rows=await (await p.request.get(base+'/guest/api/contacts')).json()
 assert.ok(rows.length>=2&&rows.every(c=>c.recruiter_name==='Protected contact'))
 assert.equal((await p.request.post(base+'/guest/api/contacts',{data:{}})).status(),403)
 assert.equal((await p.request.get(base+'/api/contacts')).status(),403)
 await p.setViewportSize({width:390,height:844})
 for(const id of ['dashboardSection','contactFormSection','savedContactsSection','detailViewerSection','weeklyReportHistorySection','recruiterDirectory','talentDirectory']){
  await open(id)
  const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
  assert.ok(overflow<=1,id+' overflows by '+overflow)
 }
 await p.setViewportSize({width:1280,height:800})
 console.log('Guest workflow passed')
 await p.goto(base+'/prod')
 await p.locator('#code').fill(key)
 await p.locator('#signin button').click()
 await p.locator('#dashboardSection.active-section').waitFor()
 await p.locator('.dashTabs').first().waitFor()
 await open('talentDirectory')
 await p.getByText('Private Example',{exact:true}).waitFor()
 for(const id of ['recruiterDirectory','savedContactsSection','detailViewerSection','weeklyReportHistorySection','telemetrySection','contactFormSection'])await open(id)
 await p.locator('[name=role_title]').waitFor()
 assert.ok(await p.locator('#contactForm [type=submit]').isEnabled())
 const api=async(path,data,method='POST')=>{
  const response=await p.request.fetch(base+'/api/'+path,{method,data,headers:{Origin:base}})
  assert.ok(response.ok(),path+' '+response.status())
  return response.status()===204?null:response.json()
 }
 const ids=[],tag='QA Fixture '+Date.now()
 const sample={company:tag,role_title:'Quality Lead',recruiter_name:'Test Recruiter',position_status:'Awaiting Decision',date_contacted:new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date()),entered_by:'Gabe',hiring_stage:'Applied',strategic_fit_score:'88'}
 await p.locator('#company').fill(tag)
 await p.locator('#recruiter_name').fill(sample.recruiter_name)
 await p.locator('[name=role_title]').fill(sample.role_title)
 const save=async method=>{
  const pending=p.waitForResponse(r=>r.url().includes('/api/contacts')&&r.request().method()===method)
  await p.locator('#contactForm [type=submit]').click()
  const r=await pending
  assert.ok(r.ok(),await r.text())
  return r.json()
 }
 ids.push((await save('POST')).id)
 await open('contactFormSection')
 await p.locator('#company').fill(tag)
 await p.locator('[data-contact-id="'+ids[0]+'"]').click()
 await p.locator('#hiring_stage').selectOption('Technical Assessment')
 await save('PUT')
 for(let i=1;i<4;i++)ids.push((await api('contacts',{...sample,company:tag+' '+i})).id)
 const saved=await api('contacts',undefined,'GET')
 assert.equal(saved.find(c=>c.id===ids[0]).hiring_stage,'Technical Assessment')
 assert.equal(+saved.find(c=>c.id===ids[1]).strategic_fit_score,88)
 const weekly=await api('reports',{selectedIds:ids})
 const detail=await api('reports/'+weekly.reportId,undefined,'GET')
 assert.equal(detail.employers.length,4)
 const csv=await p.request.get(base+'/api/reports/unemployment/export?start='+sample.date_contacted+'&end='+sample.date_contacted)
 assert.ok((await csv.text()).includes(tag))
 const publicReport=await (await p.request.get(base+'/guest/api/reports/'+weekly.reportId)).json()
 assert.ok(publicReport.employers.every(c=>c.recruiter_name==='Protected contact'))
 console.log('Contact create, autocomplete, update, weekly report and CSV passed')
 const people=async(guest=false)=>(await (await p.request.get(base+(guest?'/guest':'')+'/api/network/talent')).json()).people
 const person=async()=> (await people()).find(v=>v.name===tag)
 const publicEntry=async()=> (await people(true)).find(v=>v.name===tag)
 await api('network/talent',{name:tag,role:'Analyst',company:'Example',notes:'Private fixture',email:'test@example.invalid',visible:false})
 assert.equal(await publicEntry(),undefined)
 await api('network/talent',{...await person(),visible:true})
 assert.deepEqual(Object.keys(await publicEntry()).sort(),['company','linkedin','name','role'])
 await api('network/talent',{...await person(),archived:true})
 assert.equal(await publicEntry(),undefined)
 await api('network/talent',{...await person(),archived:false,visible:false})
 assert.equal((await person()).visible,false)
 const db=await mysql.createConnection({host:'127.0.0.1',port:Number(cfg.DB_PORT),database:'careerops_dev',user:cfg.DB_USER,password:cfg.DB_PASSWORD})
 try{
 const [[c]]=await db.execute('SELECT workflow_version FROM recruiter_tracker WHERE id=?',[ids[1]])
 const e={id:ids[1],version:c.workflow_version,key:tag,employer:tag+' 1',role:sample.role_title,source:'Fixture',mailbox:'Outlook',url:'https://outlook.live.com/',received:new Date().toISOString(),reviewer:'Gabe',kind:'Rejected',reason:'Other candidates selected'}
 assert.equal((await processFeedback(db,e)).result,'Updated')
 assert.ok((await processFeedback(db,e)).duplicate)
 const feed=await api('employer-feedback',undefined,'GET')
 assert.ok(feed.rows.some(r=>r.contact_id===ids[1]&&r.kind==='Rejected'))
 const [[check]]=await db.execute('SELECT position_status,reported_to_unemployment,hiring_stage FROM recruiter_tracker WHERE id=?',[ids[1]])
 assert.deepEqual(check,{position_status:'Rejected',reported_to_unemployment:'Yes',hiring_stage:'Applied'})
 await db.execute('UPDATE recruiter_tracker SET stage_entered_at=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 80 DAY) WHERE id=?',[ids[2]])
 const scoped={
  query:(sql,params)=>sql.includes('FROM recruiter_tracker WHERE')?db.query(sql+' AND id=?',[ids[2]]):db.query(sql,params)
 }
 assert.equal(await refresh(scoped),1)
 const updated=await api('contacts',undefined,'GET')
 assert.ok(updated.some(c=>c.id===ids[2]&&(c.follow_up_status.state==='Ghosted'||c.position_status==='Ghosted')))
 console.log('Directory visibility, feedback deduplication, reporting preservation and Ghosted passed')
 }finally{await db.end()}
 const contacts=await (await p.request.get(base+'/api/contacts')).json()
 assert.ok(contacts.some(c=>c.follow_up_status))
 const report=await (await p.request.post(base+'/report',{data:{},headers:{Origin:base}})).json()
 console.log('Measured pages',report.visits.map(v=>v.page))
 assert.ok(['Dashboard','Opportunities','Talent Network'].every(n=>report.visits.some(v=>v.page===n)))
 assert.ok(!report.visits.some(v=>v.page==='System Telemetry'))
 assert.deepEqual(errors,[])
 console.log('Admin workflow passed')
}finally{await browser?.close();child.kill()}
