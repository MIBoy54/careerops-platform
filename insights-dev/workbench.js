import {page} from './track.js'
const guest=location.pathname==='/explore'
window.devIntegrated=true
window.devGuest=guest
const names={dashboardSection:'Dashboard',contactFormSection:'Opportunities',savedContactsSection:'Contact Status',detailViewerSection:'Detail Viewer',weeklyReportHistorySection:'Weekly Reports',recruiterDirectory:'Featured Recruiters',talentDirectory:'Talent Network',telemetrySection:'System Telemetry'}
if(guest)delete names.telemetrySection
const initial=()=>Object.keys(names).find(k=>names[k]===location.hash.slice(1).replaceAll('%20',' '))||'dashboardSection'
window.devInitialSection=initial()
const original=window.fetch.bind(window)
const view=crypto.randomUUID()
if(guest)window.fetch=(url,opts={})=>{
 if(typeof url!=='string'||!url.startsWith('/api/'))return original(url,opts)
 const headers=new Headers(opts.headers)
 headers.set('X-Preview-View',view)
 return original('/guest'+url,{...opts,headers,credentials:'omit'})
}
const $=s=>document.querySelector(s)
const bar=$('.sidebar'),nav=$('.nav-list'),menu=$('#exploreMenu')||document.createElement('details')
bar.prepend(menu)
if(!menu.querySelector('summary'))menu.innerHTML='<summary>Explore</summary>'
menu.append(nav)
$('.brand').remove()
const link=(href,label)=>{
 const el=document.createElement('a')
 el.href=href;el.textContent=label
 return el
}
const home=link(guest?'/demo':'/dev','')
home.innerHTML='<img src="/careerops.png" alt="CareerOps">'
bar.prepend(home)
const closeForm=$('#interviewResults form[method=dialog]')
if(closeForm)$('#interviewResults').prepend(closeForm)
const logout=$('#logoutBtn')
if(guest){
 document.querySelector('#unemploymentExportBtn')?.setAttribute('hidden','')
 $('[data-target=telemetrySection]').remove()
 logout.remove()
 const refresh=document.createElement('button')
 refresh.textContent='Refresh sample data'
 refresh.onclick=()=>location.reload()
 $('.topbar').append(refresh)
 $('#dashboardDemoRefreshDetails').textContent=' · Local sample at time of entry'
 bar.append(link('/demo#Feedback','Feedback'),link('/demo#Help','Help'))
}else{
 bar.insertBefore(link('/admin','Customer Insights'),logout)
 logout.addEventListener('click',async e=>{
  e.stopImmediatePropagation()
  await original('/signout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
  location.replace('/prod')
 })
}
document.addEventListener('click',e=>{if(!e.target.closest('summary'))menu.open=false})
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu.open=false})
let previous
window.addEventListener('careerops:view',({detail})=>{
 const name=names[detail]
 if(!name||previous===detail)return
 if(previous&&initial()!==detail)history.pushState(null,'','#'+encodeURIComponent(name))
 previous=detail
 if(guest)page(name)
 scrollTo(0,0)
})
window.addEventListener('popstate',()=>{if(previous!==initial())nav.querySelector('[data-target="'+initial()+'"]')?.click()})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
