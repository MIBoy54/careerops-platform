const $=s=>document.querySelector(s)
async function post(path,b={}){
 const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})
 if(r.status===401&&path!=='/signin')location.replace('/prod')
 if(!r.ok)throw Error('Request failed')
 return r.json()
}
window.onpageshow=e=>{if(e.persisted)location.reload()}
if($('#signin')){
 $('#signin').onsubmit=async e=>{
 e.preventDefault()
 try{await post('/signin',{code:$('#code').value});location.replace('/prod')}
 catch{$('[role=status]').textContent='Check the current DEV access code and try again.'}
 }
}else{
 $('#exit').onclick=async()=>{await post('/signout');location.replace('/prod')}
 document.addEventListener('click',e=>{if(!e.target.closest('summary'))$('details').open=false})
 document.addEventListener('keydown',e=>{if(e.key==='Escape')$('details').open=false})
 window.onhashchange=draw
 draw()
}
async function draw(){
 const main=$('main')
 const {contacts,feedback,uptime}=await post('/workspace')
 const view=location.hash
 main.innerHTML='<section class="hero"><h1>Your CareerOps workspace</h1><p>Track opportunities and learn from visitor feedback.</p><div class="row"><a class="btn" href="#Contacts">Add contact</a><a class="outline" href="/admin">Customer Insights</a></div></section><section class="grid"><a class="card" href="#Contacts"><strong>'+contacts.length+'</strong>Employer contacts</a><a class="card" href="/admin"><strong>'+feedback+'</strong>Feedback submissions</a><a class="card" href="#Telemetry"><strong>System Telemetry</strong>Local service health</a></section>'
 if(view==='#Telemetry')main.innerHTML='<article><a href="#Dashboard">← Dashboard</a><h1>System Telemetry</h1><p>DEV server online · '+uptime+' seconds uptime</p><p>Local SQLite connection active</p></article>'
 if(view==='#Contacts'){
 main.innerHTML='<article><a href="#Dashboard">← Dashboard</a><h1>Employer contacts</h1><form><small>DEV only · Use fictional data.</small><label>Company<input name="company" required maxlength="100"></label><label>Role<input name="role" required maxlength="100"></label><label>Hiring stage<select name="stage">'+['Applied','Submitted','AI / Automated Screening','Recruiter Interview','HR Interview','Technical Assessment','1st Interview','2nd Interview','3rd Interview','Final Interview','Offer Letter'].map(s=>'<option>'+s+'</option>').join('')+'</select></label><button>Save contact</button> <button type="reset" class="outline">Reset</button><p role="status"></p></form><h2>Saved contacts</h2></article>'
 const form=$('form')
 let id
 form.onreset=()=>{id=null}
 form.onsubmit=async e=>{
 e.preventDefault()
 const button=form.querySelector('button')
 button.disabled=true
 try{await post('/workspace',{save:true,id,...Object.fromEntries(new FormData(form))});await draw()}
 catch{button.disabled=false;$('[role=status]').textContent='Unable to confirm save. Check records before retrying.'}
 }
 for(const c of contacts){
 const p=document.createElement('p'),b=document.createElement('button')
 b.textContent=c.company+' · '+c.role
 b.onclick=()=>{id=c.id;for(const k of ['company','role','stage'])form.elements[k].value=c[k];form.elements.company.focus()}
 p.append(b,' '+c.stage);$('article').append(p)
 }
 }
 main.focus();scrollTo(0,0)
}