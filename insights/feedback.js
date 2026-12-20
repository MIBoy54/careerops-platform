import {page,consent,submitted} from './track.js'
const $=s=>document.querySelector(s)
const names=['Home','Dashboard','Opportunities','Contact Status','Detail Viewer','Weekly Reports','Featured Recruiters','Talent Network','Tour','Feedback','Beta','Documentation','Privacy']
const options=items=>items.map(i=>'<option>'+i+'</option>').join('')
const select=(label,name,values)=>'<label>'+label+'<select name="'+name+'">'+options(values)+'</select></label>'
function form(beta){
 const vote=['Skip','Yes','Maybe','No']
 return '<form id="response"><p>Your feedback goes to the CareerOps team. Contact information is optional.</p>'+
 select('I am a…','persona',['Job seeker','Recruiter','Hiring manager','Business owner','Other'])+
 select('Feedback type','kind',beta?['Beta']:['Suggestion','Defect','General'])+
 ['Overall experience','Ease of navigation'].map((v,i)=>'<label>'+v+' (1–5)<select name="'+(i?'ease':'rating')+'"><option value="0">Skip</option>'+options([1,2,3,4,5])+'</select></label>').join('')+
 select('Most valuable feature','feature',names.slice(0,8))+select('Would you use CareerOps?','useIt',vote)+select('Would you pay for it?','pay',vote)+
 '<label>What would you improve? Please omit personal details.<textarea name="message" maxlength="1500" rows="4"></textarea></label><label><input type="checkbox" name="beta" '+(beta?'checked required':'')+'> Interested in beta testing</label><label>Name (optional)<input name="name" maxlength="80"></label><label>Email (only for replies or beta)<input name="email" maxlength="254" type="email"></label><label><input type="checkbox" name="consent"> I agree to be contacted about this submission.</label><button>Submit</button><p role="status"></p></form>'
}

$('#panel').innerHTML=form(false)
page('Feedback')
document.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>{
 const yes=b.dataset.choice==='yes'
 consent(yes)
 $('#choice').textContent=yes?'Analytics allowed.':'Analytics declined.'
})
if(location.hash==='#privacy')$('#privacy').open=true
 if($('#response'))$('#response').onsubmit=async e=>{
 e.preventDefault()
 const f=e.target,b=Object.fromEntries(new FormData(f))
 b.rating=+b.rating;b.ease=+b.ease;b.consent=!!b.consent;b.beta=!!b.beta
 const status=f.querySelector('[role=status]'),button=f.querySelector('button')
 if((b.beta||b.email||b.name||b.consent)&&(!b.email||!b.consent)){status.textContent='Provide an email and permission, or remove contact details and beta interest.';return}
 button.disabled=true
 try{
 const r=await fetch('/insights/feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})
 if(!r.ok)throw Error(r.status>=500?'Feedback is temporarily unavailable. Please try again later.':r.status===429?'Please wait a moment.':'Add a rating or comment and check your contact preferences.')
 const {id}=await r.json()
 if(f.isConnected){submitted();f.textContent='Thank you. Your tracking number is CO-'+id}
 }catch(err){button.disabled=false;status.textContent=err.message}
 }