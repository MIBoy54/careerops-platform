const uuid=()=>crypto.randomUUID()
const now=()=>Date.now()
const mode=new URLSearchParams(location.search).get('internal')
if(mode==='1')sessionStorage.internalPreview='yes'
if(mode==='0')delete sessionStorage.internalPreview
const internal=location.pathname==='/work'||sessionStorage.internalPreview==='yes'||navigator.webdriver
export const allowed=()=>!internal&&localStorage.careeropsMetrics==='yes'
let row,last=now(),tick=last,current='Home',lastTarget,burst=[]
function count(){
 const t=now()
 if(row&&active&&allowed())row.ms+=Math.max(0,Math.min(t,last+60000)-tick)
 tick=t
}
let active=!document.hidden&&document.hasFocus()
function flush(){
 count()
 if(row&&allowed())fetch('/insights/visit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(row),keepalive:true}).catch(()=>{})
}
export function page(name){
 flush()
 current=name
 row=null
 if(!allowed())return
 const t=now()
 if(!sessionStorage.sid||t-Number(sessionStorage.activity)>=1800000)sessionStorage.sid=uuid()
 sessionStorage.activity=t
 last=tick=t
 const origin=document.referrer?new URL(document.referrer).hostname:''
 row={id:uuid(),visitor:localStorage.careeropsBrowser||=uuid(),sid:sessionStorage.sid,page:name,
 device:innerWidth<760?'Mobile':'Desktop',source:!origin?'Direct':/(^|\.)linkedin\.com$/.test(origin)?'LinkedIn':'Other',
 ms:0,menus:0,clicks:0,rapid:0,errors:0,load:Math.round(performance.getEntriesByType('navigation')[0]?.loadEventEnd||0),startedForm:0,submitted:0}
 flush()
}
function activity(e){
 if(!allowed()){row=null;return}
 count()
 if(!row||now()-last>=1800000)page(current)
 if(active===false&&document.hasFocus()&&!document.hidden)active=true
 last=Number(sessionStorage.activity=now())
 if(e.type==='click'){
  row.clicks++
  if(e.target.closest('header summary,.sidebar summary')&&!e.target.closest('details').open)row.menus++
  burst=lastTarget===e.target?burst.filter(t=>last-t<2000):[]
  lastTarget=e.target;burst.push(last)
  if(burst.length===3)row.rapid++
 }
 if(e.type==='input'&&e.target.closest('#response'))row.startedForm=1
}
for(const type of ['click','keydown','pointermove','scroll','input','touchstart'])addEventListener(type,activity,{capture:true,passive:true})
for(const type of ['visibilitychange','blur','focus','pagehide','pageshow'])addEventListener(type,()=>{
 flush();active=!document.hidden&&document.hasFocus()&&type!=='pagehide'&&type!=='blur'
},true)
setInterval(()=>{if(active&&now()-last<75000)flush()},15000)
for(const type of ['error','unhandledrejection'])addEventListener(type,()=>{if(row)row.errors++})
export function submitted(){if(row){row.submitted=1;flush()}}
export function consent(yes){
 localStorage.careeropsMetrics=yes?'yes':'no'
 if(!yes){row=null;delete localStorage.careeropsBrowser;delete sessionStorage.sid}
 else page(current)
}

export function install(){
 const nav=document.querySelector('.nav-list')
 if(!nav||document.querySelector('#shareFeedback'))return
 const link=document.createElement('a')
 link.href='/insights/feedback.html'
 link.textContent='Share feedback'
 link.id='shareFeedback'
 link.style.cssText='background:#176435;color:white;display:block;padding:10px;text-align:center;border-radius:8px'
 nav.append(link)
 if(!localStorage.careeropsMetrics){
  const box=document.createElement('div')
  box.style.cssText='background:white;color:#123;padding:12px;font-size:14px'
  box.innerHTML='Allow CareerOps to measure page visits, clicks and active time? <a href="/insights/feedback.html#privacy">Privacy</a><button type="button">Allow</button><button type="button">Decline</button>'
  box.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{consent(i===0);box.remove()})
  nav.append(box)
 }
 const names={dashboardSection:'Dashboard',contactFormSection:'Opportunities',savedContactsSection:'Contact Status',detailViewerSection:'Detail Viewer',weeklyReportHistorySection:'Weekly Reports',recruiterDirectory:'Featured Recruiters',talentDirectory:'Talent Network',documentationSection:'Documentation',telemetrySection:'System Telemetry'}
 let lastPage
 const view=id=>{const label=names[id];if(label&&label!==lastPage){page(label);lastPage=label}}
 view(document.querySelector('.careerops-section.active-section')?.id||'dashboardSection')
 window.addEventListener('careerops:view',e=>view(e.detail))
}
