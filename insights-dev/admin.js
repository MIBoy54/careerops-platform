window.onpageshow=e=>{if(e.persisted)location.reload()}
const $=s=>document.querySelector(s)
let key='',tab='Overview',data
const tabs=['Overview','Page engagement','Visitor journeys','Customer feedback','Beta program','Enhancement backlog']
const day=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(t)
const unique=a=>new Set(a).size
const pct=(n,d)=>d?Math.round(n/d*100)+'%':'—'
const duration=ms=>Math.floor(ms/60000)+'m '+Math.floor(ms/1000%60)+'s'
const sum=(rows,k)=>rows.reduce((n,r)=>n+r[k],0)
const group=(rows,k)=>Object.groupBy(rows,r=>r[k])
const counts=(rows,k)=>Object.entries(group(rows,k)).map(([v,a])=>[v,a.length])
const node=(tag,t)=>{const e=document.createElement(tag);e.textContent=t;return e}
const out=$('#report')
function table(title,labels,rows){
 out.append(node('h2',title))
 const wrap=node('div',''),tbl=node('table','')
 wrap.className='scroll'
 for(const [i,row] of [labels,...rows].entries()){
 const tr=node('tr','')
 for(const v of row)tr.append(node(i?'td':'th',v))
 tbl.append(tr)
 }
 wrap.append(tbl);out.append(wrap)
}
const inputs=['Exit %','Short visit (s)','Same page visits','Rapid bursts','Abandoned %','Load (s)'].map((label,i)=>{
 const l=node('label',label),x=node('input','')
 x.type='number';x.min=0;x.value=localStorage['threshold'+i]??[50,10,3,1,40,3][i]
 x.onchange=()=>{localStorage['threshold'+i]=x.value;render()}
 l.append(x);$('#settings').append(l);return x
})
function render(){
 const [exit,short,repeats,bursts,abandon,load]=inputs.map(x=>+x.value)
 const inRange=t=>day(t)>=$('#from').value&&day(t)<=$('#to').value
 const visits=data.visits.filter(v=>inRange(v.started)),feedback=data.feedback.filter(f=>inRange(f.created))
 const sessions=Object.values(group(visits,'sid')),byPage=Object.entries(group(visits,'page'))
 const ended=Object.values(group(data.visits,'sid')).map(s=>s.at(-1)).filter(v=>inRange(v.started)&&Date.now()-v.seen>=1800000)
 const people=Object.values(group(visits,'visitor'))
 const beta=feedback.filter(f=>f.beta)
 out.replaceChildren()
 for(const b of document.querySelectorAll('#tabs button')){
 b.setAttribute('aria-pressed',String(b.textContent===tab))
 b.className=b.textContent===tab?'':'outline'
 }
 const grid=node('div','');grid.className='grid'
 for(const [label,value] of [['Unique browsers',people.length],['Sessions',sessions.length],['Active / visit',visits.length?duration(sum(visits,'ms')/visits.length):'—'],['Feedback',feedback.length],['Beta requests',beta.length]]){
 const card=node('div',label);card.className='card';card.prepend(node('strong',value));grid.append(card)
 }
 out.append(grid,node('small','Consenting browsers only. Time pauses after 60 idle seconds or loss of focus. Exits are inferred after 30 minutes. Refresh for the latest data.'))
 if(tab==='Overview'){
 out.append(node('p','Returning browsers in range · '+people.filter(p=>unique(p.map(v=>v.sid))>1).length))
 for(const [title,k] of [['Devices','device'],['Referrals','source']])table(title,[title,'Sessions'],counts(sessions.map(s=>s[0]),k))
 table('Visitor actions',['Action','Sessions'],['Home','Dashboard','Talent Network','Feedback','Beta'].map(p=>[p,sessions.filter(s=>s.some(v=>v.page===p)).length]))
 table('Customer interest',['Question','Yes','Maybe','No'],['useIt','pay'].map(k=>[k==='pay'?'Would pay':'Would use',...['Yes','Maybe','No'].map(v=>feedback.filter(f=>f[k]===v).length)]))
 table('Ratings',['Measure','Average / 5'],['rating','ease'].map(k=>{const a=feedback.filter(f=>f[k]);return [k==='rating'?'Satisfaction':'Ease of navigation',a.length?(sum(a,k)/a.length).toFixed(1):'—']}))
 table('Visitor types',['Role','Responses'],counts(feedback,'persona'))
 }
 if(tab==='Page engagement'){
 const rows=byPage.map(([name,a])=>{
 const avg=sum(a,'ms')/a.length,ex=ended.filter(v=>v.page===name).length
 const starts=sum(a,'startedForm'),lost=a.filter(v=>v.startedForm&&!v.submitted&&Date.now()-v.seen>=1800000).length
 const flags=[ex/a.length*100>exit&&'Exits',avg<short*1000&&'Short',Object.values(group(a,'sid')).some(s=>s.length>=repeats)&&'Returns',sum(a,'rapid')>=bursts&&'Rapid clicks',lost/starts*100>abandon&&'Abandonment',a.some(v=>v.load>load*1000)&&'Slow load'].filter(Boolean)
 return [name,a.length,duration(avg),duration(sum(a,'ms')),pct(ex,a.length),sum(a,'clicks'),sum(a,'menus'),Math.round(sum(a,'load')/a.length),sum(a,'errors'),pct(lost,starts),flags.join(', ')]
 })
 table('Page engagement',['Page','Views','Avg active','Total active','Exit rate','Clicks','Explore opens','Document load ms','Errors','Form loss','Investigate'],rows)
 }
 if(tab==='Visitor journeys'){
 table('Navigation paths',['Pages in order','Sessions'],counts(sessions.map(s=>({path:s.map(v=>v.page).join(' → ')})),'path'))
 table('Entry pages',['Page','Sessions'],counts(sessions.map(s=>s[0]),'page'))
 table('Estimated exits',['Page','Sessions'],counts(ended,'page'))
 }
 if(tabs.indexOf(tab)>=3){
 out.append(node('h2',tab))
 const list=tab==='Beta program'?beta:tab==='Enhancement backlog'?feedback.filter(f=>f.kind!=='Beta'):feedback
 if(!list.length)out.append(node('p','No submissions in this period.'))
 for(const f of list){
 const item=node('details','');item.className='card'
 item.append(node('summary',['CO-'+f.id,day(f.created),f.kind,f.state].join(' · ')),node('p',f.message),node('p',f.persona+' · '+f.feature))
 if(f.email)item.append(node('p','Contact opt-in · '+f.name+' '+f.email))
 const select=node('select','');select.setAttribute('aria-label','Status for CO-'+f.id)
 for(const state of data.states)select.append(new Option(state,state,false,state===f.state))
 select.onchange=async()=>{try{await request('/state',{id:f.id,state:select.value});await refresh()}catch{select.value=f.state;$('[role=status]').textContent='Update failed'}}
 item.append(select);out.append(item)
 }
 }
}
async function request(path,body){
 const r=await fetch(path,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)})
 if(!r.ok)throw Error()
 return r.json()
}
async function refresh(){
 try{
 data=await request('/report',{})
 $('#login').hidden=true;$('#controls').hidden=false
 $('[role=status]').textContent=''
 render()
 }catch{$('[role=status]').textContent='Unable to load. Check your administrator code.';$('#controls').hidden=true;$('#login').hidden=false}
}
function dates(){
 const n=+$('#days').value
 if(n){
 const d=new Date(day(Date.now())+'T12:00:00Z');$('#to').value=day(d);d.setUTCDate(d.getUTCDate()-n+1);$('#from').value=day(d)
 }
 if(data)render()
}
dates()
$('#days').onchange=dates
for(const field of ['#from','#to'])$(field).onchange=()=>{$('#days').value='0';render()}
for(const label of tabs){
 const b=node('button',label);b.className='outline'
 b.onclick=()=>{tab=label;render()}
 $('#tabs').append(b)
}
$('#login').onsubmit=e=>{e.preventDefault();key=$('#login input').value.trim();$('#login input').value='';refresh()}
$('#refresh').onclick=refresh
$('#exit').onclick=async()=>{await request('/signout',{});location.replace('/prod')}
if((await fetch('/report',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).ok)await refresh()
