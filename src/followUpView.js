import {stageLabel} from './contactWorkflow.js';
export function arrange(form){
 if(form.querySelector('#planSummary'))return;
 form.classList.add('workflow-editor');
 const grid=form.querySelector('.grid');
 const fields={
 role_title:'Role title',requisition_id:'Requisition ID',application_source:'Application source',
 strategic_fit_score:'Strategic fit (0–100)',next_action:'Next action',industry_source:'Industry source',
 last_verified_date:'Last verified',expected_decision_date:'Expected decision',follow_up_override:'Manual follow-up date',
 last_response_date:'Last meaningful response',updated_by:'Updated by',ghosted_date:'Ghosted on',
 last_follow_up_date:'Last follow-up',follow_up_count:'Follow-ups this stage',stage_entered_at:'Stage entered',
 role_type:'Role specialty',workflow_version:'Version'
 };
 for(const [name,title] of Object.entries(fields)){
   if(form.elements[name])continue;
   const box=document.createElement('div'),label=document.createElement('label'),input=document.createElement('input');
   box.className='field';label.textContent=title;label.htmlFor=input.id=input.name=name;
   input.type=name.endsWith('_date')||name==='follow_up_override'?'date':'text';
   if(name==='strategic_fit_score')Object.assign(input,{type:'number',min:0,max:100});
   if(['updated_by','ghosted_date','last_follow_up_date','follow_up_count','stage_entered_at'].includes(name))input.readOnly=true;
   if(name==='workflow_version')box.hidden=true;
   box.append(label,input);grid.append(box);
 }
 const info=document.createElement('p');info.id='planSummary';info.setAttribute('role','status');
 const draft=document.createElement('details');
 draft.innerHTML='<summary>Review a draft · no email sent</summary><label>Message type<select><option>Follow-up</option><option>Interview thank-you</option></select></label><textarea rows="5" aria-label="Draft message"></textarea>';
 const renderDraft=()=>{
  const who=form.elements.recruiter_name.value||'there';
  const role=form.elements.role_title.value||'the opportunity';
  const company=form.elements.company.value;
  draft.querySelector('textarea').value='Hi '+who+',\n\n'+(draft.querySelector('select').selectedIndex?'Thank you for taking the time to discuss '+role+' at '+company+'. I appreciated learning about the team and would welcome the chance to continue the conversation.':'I’m following up on '+role+' at '+company+'. Is there an update on timing or next steps?')+'\n\nBest,\nBruce';
 };
 draft.querySelector('select').onchange=renderDraft;
 draft.ontoggle=()=>{if(draft.open)renderDraft()};
 form.addEventListener('reset',()=>{draft.open=false;draft.querySelector('textarea').value=''});
 const log=document.createElement('label');
 log.innerHTML='<input type="checkbox" name="log_follow_up" value="yes"> Log a follow-up already sent today';
 const expand=document.createElement('button');expand.type='button';expand.id='expandContactSections';expand.textContent='Expand all';
 const groups=[];
 const guest=window.currentUser?.role==='guest';
 if(guest){
   draft.hidden=true;
   info.textContent='Read-only preview · Private follow-up details are hidden.';
 }
 function move(to,names){
  for(const n of names.split(' ')){
   const field=form.elements[n]?.closest('.field');
   if(field)to.append(field);
  }
 }
 const identity=document.createElement('div');identity.className='grid';
 move(identity,'company role_title recruiter_name');
 const top=document.createElement('div');top.className='grid focus-fields';
 move(top,'hiring_stage position_status strategic_fit_score next_action follow_up_override');
 const due=document.createElement('div');
 due.className='field';
 due.innerHTML='<label for="computedDue">Follow-up date</label><input readonly id="computedDue" placeholder="Calculated on save">';
 if(guest)due.querySelector('input').placeholder='Private';
 top.insertBefore(due,top.querySelector('#follow_up_override').closest('.field'));
 const secondary=document.createElement('div');secondary.className='grid';
 move(secondary,'date_contacted expected_decision_date last_response_date interview_date');
 top.querySelector('label[for=hiring_stage]').textContent='Hiring stage';
 form.querySelector('label[for=role_level]').textContent='Role level';
 const next=top.querySelector('#next_action').closest('.field');next.classList.add('action-wide');
 grid.before(identity,top,info,secondary,draft,log,document.createElement('br'),expand);
 for(const [title,names] of [
 ['Opportunity','role_level role_category role_type location comp_range requisition_id application_source industry industry_source'],
 ['Contact details','relationship_status phone email address website'],
 ['Activity & notes','notes'],
 ['History & verification','entered_by updated_by last_verified_date stage_entered_at last_follow_up_date follow_up_count ghosted_date']]){
  const d=document.createElement('details'),summary=document.createElement('summary'),box=document.createElement('div');
  summary.textContent=title;summary.style.cssText='cursor:pointer;font-weight:bold;padding:14px 0';
  box.className='grid';move(box,names);d.append(summary,box);grid.before(d);groups.push(d);
 }
 groups[0].open=true;
 expand.onclick=()=>{const open=groups.some(d=>!d.open);groups.forEach(d=>d.open=open)};
 groups.forEach(d=>d.ontoggle=()=>expand.textContent=groups.every(g=>g.open)?'Collapse all':'Expand all');
 form.addEventListener('invalid',e=>{const d=e.target.closest('details');if(d)d.open=true},true);
 form.addEventListener('reset',()=>{info.textContent=guest?'Read-only preview · Private follow-up details are hidden.':'Schedule calculated on save';log.hidden=true;form.elements.entered_by.removeAttribute("inert")});
 log.hidden=true;
 form.addEventListener('change',e=>{
  if(!['hiring_stage','position_status','last_response_date','expected_decision_date','follow_up_override','strategic_fit_score','interview_date'].includes(e.target.name))return;
  const closed=['Closed','Ghosted','Rejected','Position Filled','Position Canceled','Withdrawn','Offer Declined','Offer Rescinded','Accepted','Offer Accepted','Hired'].includes(form.elements.position_status.value);
  due.querySelector('input').value=closed?'No follow-up':form.elements.follow_up_override.value||form.elements.expected_decision_date.value;
  info.textContent=closed?'Routine reminders paused':'Schedule recalculated on save';
  log.hidden=true;log.querySelector('input').checked=false;
 });
 form.elements.last_response_date.onchange=()=>{
  if(form.elements.position_status.value==='Ghosted'&&form.elements.last_response_date.value>=(form.elements.ghosted_date.value||'1000-01-01'))
   form.elements.position_status.value='Awaiting Decision';
 };
}
export function describe(form,c){
 const p=c.follow_up_status;
 if(!p)return;
 form.querySelector('#computedDue').value=p.due||'';
 form.elements.entered_by.setAttribute("inert","");
 const info=form.querySelector('#planSummary');
 info.textContent='#'+c.id+' · '+p.state+(c.legacy_contact_anchor&&!c.stage_entered_at&&!c.last_response_date?' · Based on Date Contacted '+c.legacy_contact_anchor:'')+(p.due?' · Follow up '+p.due:'')+(p.limit?' · Ghosted threshold '+p.limit:'');
 form.elements.log_follow_up.parentNode.hidden=!p.due;
}
export function queue(rows,edit){
 const panel=document.getElementById('followQueue');
 if(!panel)return;
 panel.replaceChildren();
 const priorities=['Escalated','Overdue','Due today','Due soon','Review before outreach','Needs review'];
 const rank=c=>priorities.indexOf(c.follow_up_status?.state);
 const thanks=rows.filter(c=>c.follow_up_status?.thank_you);
 if(thanks.length){
  const group=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='Review interview thank-you within 24 hours ('+thanks.length+')';group.append(summary);
  for(const c of thanks){
   const b=document.createElement('button');b.type='button';b.textContent=c.company;b.onclick=()=>edit(c);group.append(b);
  }
  panel.append(group);
 }
 const sorted=rows.filter(c=>rank(c)>=0).sort((a,b)=>rank(a)-rank(b)||(b.strategic_fit_score||0)-(a.strategic_fit_score||0));
 for(const state of priorities){
  const matches=sorted.filter(c=>c.follow_up_status.state===state);
  if(!matches.length)continue;
  const d=document.createElement('details'),s=document.createElement('summary');
  s.textContent=state+' ('+matches.length+')';d.append(s);d.open=rank(matches[0])<3;
  for(const c of matches){
   const button=document.createElement('button');button.type='button';
   button.textContent=[c.follow_up_status.due,c.company,stageLabel(c.hiring_stage),c.next_action].filter(Boolean).join(' · ');
   button.onclick=()=>edit(c);d.append(button);
  }
  panel.append(d);
 }

 const reports=document.createElement('details');
 const heading=document.createElement('summary');
 heading.textContent='Ghosted rates';
 reports.append(heading);
 const select=document.createElement('select');
 select.setAttribute('aria-label','Group ghosting rates by');
 for(const [key,title] of Object.entries({company:'Employer',hiring_stage:'Hiring stage'})){
  select.add(new Option(title,key));
 }
 const table=document.createElement('table');
 function chart(){
  table.replaceChildren();
  const groups=new Map();
  for(const row of rows){
   const label=(select.value==='hiring_stage'?stageLabel(row.hiring_stage):row[select.value])?.trim()||'Not recorded';
   const counts=groups.get(label)||[0,0];
   counts[1]++;
   if(row.follow_up_status?.state==='Ghosted')counts[0]++;
   groups.set(label,counts);
  }
  const header=table.insertRow();
  for(const title of [select.selectedOptions[0].text,'Ghosted / total','Rate']){
   const th=document.createElement('th');th.textContent=title;header.append(th);
  }
  for(const [name,[n,total]] of [...groups].sort((a,b)=>b[1][0]-a[1][0])){
   const tr=table.insertRow();
   tr.insertCell().textContent=name;
   tr.insertCell().textContent=n+' / '+total;
   tr.insertCell().textContent=(100*n/total).toFixed(1)+'%';
  }
 }
 select.onchange=chart;
 reports.ontoggle=()=>{if(reports.open)chart()};
 reports.append(select,table);
 if(rows.some(c=>c.follow_up_status))panel.append(reports);
}
