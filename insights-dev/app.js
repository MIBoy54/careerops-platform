import {page,consent,submitted} from './track.js'
const $=s=>document.querySelector(s)
const names=['Home','Dashboard','Opportunities','Contact Status','Detail Viewer','Weekly Reports','Featured Recruiters','Talent Network','Tour','Feedback','Beta','Documentation','Privacy']
const link=(name,label=name,style='')=>'<a class="'+style+'" href="'+(document.documentElement.hasAttribute('data-integrated')&&names.slice(1,8).includes(name)?'/explore':'')+'#'+name+'">'+label+'</a>'
const cards=items=>'<div class="grid">'+items.map(([n,t])=>'<div class="card"><strong>'+n+'</strong>'+t+'</div>').join('')+'</div>'
const options=items=>items.map(i=>'<option>'+i+'</option>').join('')
const select=(label,name,values)=>'<label>'+label+'<select name="'+name+'">'+options(values)+'</select></label>'
const actions='<div class="row">'+link('Feedback','Share feedback','btn')+link('Beta','Join the beta program','outline')+'</div>'
const home='<section class="hero"><h1>Bringing Clarity to the Job Search</h1><p>Connecting talent, recruiters and opportunities through transparency, technology and human insight.</p><div class="row">'+link('Dashboard','Explore Dashboard →','btn')+link('Talent Network','Talent Network','outline')+link('Tour','Take a guided tour')+'</div></section>'+
 '<section><h2>Our Mission</h2>Empower job seekers with the tools, insights and connections needed to navigate today’s hiring market.'+
 cards([['▥','Job Search Intelligence'],['◎','Professional Networking'],['✓','AI-Assisted Workflows']])+
 '<h2>Help shape CareerOps</h2><p>Tell us what would make your next search easier.</p>'+actions+'</section>'
const content={
 Dashboard:cards([[12,'Applications'],[4,'Awaiting a decision'],[2,'Interviews']])+'<button id="results">View sample results</button><dialog><button id="close">Close ×</button><h2>Application results</h2><p>Sample Health · QA Lead · Awaiting decision</p><p>Example Labs · Test Engineer · Interview</p></dialog>',
 Opportunities:'Review the employer, role, hiring stage and next action.'+cards([['Sample Health','QA Lead · Follow up Friday']])+link('Contact Status'),
 'Contact Status':'Sample Health · Awaiting decision · Follow up Friday. '+link('Detail Viewer'),
 'Detail Viewer':'Sample Health · QA Lead · Remote · Application submitted. '+link('Weekly Reports'),
 'Weekly Reports':'This week’s example includes two applications and one recruiter conversation.',
 'Featured Recruiters':cards([['Alex Sample','Technical recruiter · Example Staffing']]),
 'Talent Network':cards([['Taylor Example','Quality Engineering'],['Morgan Sample','Business Operations']]),
 About:'CareerOps grew from a job seeker’s effort to track applications and follow-ups. Gabe helps with engineering, Dot supports daily review and research agents investigate openings. People review decisions. '+actions,
 Help:'Open Explore to switch pages. Select CareerOps to return home. Press Escape to close a dialog. '+link('Tour','Start the tour'),
 Documentation:'<h2>What can I explore?</h2>View sample application trends and professional directories. This DEV preview uses fictional records.<h2>Can I edit records?</h2>Guest access is read-only. You can submit feedback or request beta access locally.<h2>What’s ahead?</h2>We’re evaluating navigation improvements and beta demand. '+link('Privacy'),
 Privacy:'This local preview stores optional random browser and session IDs, page names, time, broad device and referral categories, click counts and errors. It never records typed content as analytics. Feedback is stored separately. Contact details require permission. Local records remain until removed by the developer. Changing your choice affects future tracking only.<p><button data-choice="yes">Allow analytics</button> <button data-choice="no">Decline analytics</button></p><p role="status"></p>',
 Tour:'<ol><li>Open Dashboard to see how applications are progressing.</li><li>Choose Opportunities to review a next action.</li><li>Meet sample professionals in Talent Network.</li></ol>'+link('Dashboard','Start with the dashboard','btn')
}
function form(beta){
 const vote=['Skip','Yes','Maybe','No']
 return '<form id="response"><p>DEV preview · Use test details only. No emails will be sent.</p>'+
 select('I am a…','persona',['Job seeker','Recruiter','Hiring manager','Business owner','Other'])+
 select('Feedback type','kind',beta?['Beta']:['Suggestion','Defect','General'])+
 ['Overall experience','Ease of navigation'].map((v,i)=>'<label>'+v+' (1–5)<select name="'+(i?'ease':'rating')+'"><option value="0">Skip</option>'+options([1,2,3,4,5])+'</select></label>').join('')+
 select('Most valuable feature','feature',names.slice(0,8))+select('Would you use CareerOps?','useIt',vote)+select('Would you pay for it?','pay',vote)+
 '<label>What would you improve? Please omit personal details.<textarea name="message" maxlength="1500" rows="4"></textarea></label><label><input type="checkbox" name="beta" '+(beta?'checked required':'')+'> Interested in beta testing</label><label>Name (optional)<input name="name" maxlength="80"></label><label>Email (only for replies or beta)<input name="email" maxlength="254" type="email"></label><label><input type="checkbox" name="consent"> I agree to be contacted about this submission.</label><button>Submit</button><p role="status"></p></form>'
}
$('nav').innerHTML=names.map(n=>link(n)).join('')
$('aside').hidden=!!localStorage.analytics
document.addEventListener('click',e=>{
 if(!e.target.closest('summary'))$('details').open=false
 const value=e.target.dataset.choice
 if(value){consent(value==='yes');$('aside').hidden=true;if($('#response')===null&&$('[role=status]'))$('[role=status]').textContent='Preference saved.'}
})
document.addEventListener('keydown',e=>{if(e.key==='Escape')$('details').open=false})
function draw(){
 const id=location.hash.slice(1).replaceAll('%20',' ')
 const name=names.concat(['About','Help']).includes(id)?id:'Home'
 if(document.documentElement.hasAttribute('data-integrated')&&names.slice(1,8).includes(name)){
  location.replace('/explore#'+encodeURIComponent(name));return
 }
 page(name)
 const main=$('main')
 main.innerHTML=name==='Home'?home:'<article>'+link('Home','← Home')+'<h1>'+name+'</h1>'+(content[name]||form(name==='Beta'))+'</article>'
 main.focus();scrollTo(0,0)
 if($('#results')){
 $('#results').onclick=()=>$('dialog').showModal()
 $('#close').onclick=()=>$('dialog').close()
 }
 if($('#response'))$('#response').onsubmit=async e=>{
 e.preventDefault()
 const f=e.target,b=Object.fromEntries(new FormData(f))
 b.rating=+b.rating;b.ease=+b.ease;b.consent=!!b.consent;b.beta=!!b.beta
 const status=f.querySelector('[role=status]'),button=f.querySelector('button')
 if((b.beta||b.email||b.name||b.consent)&&(!b.email||!b.consent)){status.textContent='Provide an email and permission, or remove contact details and beta interest.';return}
 button.disabled=true
 try{
 const r=await fetch('/feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})
 if(!r.ok)throw Error(r.status===429?'Please wait a moment.':'Add a rating or comment and check your contact preferences.')
 const {id}=await r.json()
 if(f.isConnected){submitted();f.textContent='Thank you. Your tracking number is CO-'+id}
 }catch(err){button.disabled=false;status.textContent=err.message}
 }
}
addEventListener('hashchange',draw);draw()
