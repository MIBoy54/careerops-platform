import {INTERVIEW_STAGES} from './contactWorkflow.js';
import {queue} from './followUpView.js';

const date=c=>String(c.date_contacted||'').slice(0,10);
const stage=c=>c.hiring_stage||'Unclassified';
const state=c=>c.follow_up_status?.state;
const percent=(n,total)=>total?(100*n/total).toFixed(1)+'%':'—';
const number=n=>n.toLocaleString('en-US');
function element(tag,text,cls){
 const el=document.createElement(tag);
 if(text!=null)el.textContent=text;
 if(cls)el.className=cls;
 return el;
}
function button(text,click,cls){
 const b=element('button',text,cls);b.type='button';b.onclick=click;return b;
}
function groups(rows,fn){
 const map=new Map();
 for(const c of rows){
   const name=fn(c)||'Not recorded';
   if(!map.has(name))map.set(name,[]);
   map.get(name).push(c);
 }
 return [...map].sort((a,b)=>b[1].length-a[1].length);
}
export function dashboard(rows,{demo,edit,reported}){
 const root=document.getElementById('careerDash');
 if(!root)return;

 const section=root.closest('#dashboardSection');
 const standard=section.querySelector('.contact-summary-card');
 const grid=section.querySelector('.dashboard-grid');
 if(!root.dataset.built){
  root.dataset.built='yes';
  const details=element('details',null,'dashArchive');
  details.append(element('summary','Additional statistics · all records'));
  grid.before(details);
  details.append(section.querySelector('.dashboard-kpi-row'),grid);

  section.querySelector('#dashboardKpiInterviewRate').nextElementSibling.textContent='Interview-stage share';
  section.querySelector('#dashboardKpiInterviews').nextElementSibling.textContent='Records at interview stages';
  root.dataset.view=demo||!rows.some(c=>state(c))?'Pipeline':'Today';
 }
 const stamp=document.getElementById('dashUpdated');
 stamp.textContent=demo?'Last updated · Snapshot time unavailable':'Last updated · '+new Date().toLocaleString('en-US',{timeZone:'America/Chicago',timeZoneName:'short'});
 const queueBox=document.getElementById('followQueue');
 const views=['Pipeline','Reporting'];
 if(!demo&&rows.some(c=>state(c)))views.unshift('Today');
 if(!views.includes(root.dataset.view))root.dataset.view='Pipeline';
 const dialog=document.getElementById('dashRecords');
 if(dialog.open)dialog.close();
 function drill(label,list){
  dialog.replaceChildren();
  const heading=element('h2',label+' · '+number(list.length));
  heading.id='dashRecordTitle';
  dialog.append(button('Close',()=>dialog.close(),'dashClose'),heading);
  if(!list.length)dialog.append(element('p','No matching records.'));
  for(const c of list){
   const b=button([c.company||'Unknown company',c.role_title||c.role_level,stage(c),c.position_status,date(c)].filter(Boolean).join(' · '),()=>{dialog.close();edit(c)},'dashRecord');
   dialog.append(b);
  }
  dialog.showModal();dialog.scrollTop=0;
 }
 function draw(){
  const view=root.dataset.view;
  const current=view==='Today';
  const list=rows;
  section.append(queueBox,standard);
  root.replaceChildren();
  const nav=element('nav',null,'dashTabs');nav.setAttribute('aria-label','Dashboard views');
  for(const label of views){
   const tab=button(label,()=>{root.dataset.view=label;draw();root.querySelector('[aria-pressed=true]').focus()});
   tab.setAttribute('aria-pressed',String(label===view));nav.append(tab);
  }
  root.append(nav);
  const cards=element('div',null,'dashMetrics'),panels=element('div',null,'dashPanels');
  root.append(cards,panels);
  const metric=(label,set,base)=>{
   const b=button('',()=>drill(label,set),'dashMetric');
   b.append(element('strong',base===undefined?number(set.length):percent(set.length,base)),element('span',label));
   if(base!==undefined)b.append(element('small',number(set.length)+' of '+number(base)));
   cards.append(b);
  };
  function panel(title,caption){
   const p=element('article');p.append(element('h2',title));
   if(caption)p.append(element('p',caption));panels.append(p);return p;
  }
  function bar(p,label,set,total,detail){
   const b=button('',()=>drill(label,set),'dashBar');
   b.append(element('span',label),element('b',number(set.length)));
   if(detail)b.append(element('small',detail));
   const rail=element('div'),fill=element('div');fill.style.width=(total?100*set.length/total:0)+'%';rail.append(fill);b.append(rail);p.append(b);
  }
  function breakdown(title,fn,caption=''){
   const p=panel(title,caption);
   for(const [name,set] of groups(list,fn))bar(p,name,set,list.length);
   if(!list.length)p.append(element('p','No records.'));
  }
  standard.hidden=view!=='Pipeline';
  if(current){
   const due=list.filter(c=>['Escalated','Overdue','Due today'].includes(state(c)));
   metric('Due or overdue',due);
   for(const key of ['Due soon','Current','Needs review'])metric(key,list.filter(c=>state(c)===key));
   const p=panel('Follow-up priorities','Select a count to review the contacts.');
   for(const key of ['Escalated','Overdue','Due today'])bar(p,key,due.filter(c=>state(c)===key),due.length);
   const next=panel('Check before outreach','Review records with incomplete dates or follow-up exceptions.');
   for(const key of ['Needs review','Review before outreach','Monitoring'])bar(next,key,list.filter(c=>state(c)===key),list.length);
   queue(list,edit);
   root.append(queueBox);
   queueBox.querySelectorAll('details').forEach(d=>d.open=false);
  }else{
   queueBox.replaceChildren();
   if(view==='Pipeline'){
    metric('Total records',list);metric('Awaiting decision',list.filter(c=>c.position_status==='Awaiting Decision'));
    metric('On hold',list.filter(c=>c.position_status==='On-hold'));metric('Interview stage',list.filter(c=>INTERVIEW_STAGES.includes(stage(c))));
    const stages=panel('Last recorded stage','Includes closed opportunities.');
    const ordered=new Map([
      'Applied','Submitted','Recruiter Interview','HR Interview',
      '1st Interview','2nd Interview','3rd Interview','Hiring Interview','Offer Letter'
    ].map(label=>[label,[]]));
    for(const contact of list){
      // The display label differs from the stored final-round value.
      const label=stage(contact)==='Final Interview'?'Hiring Interview':stage(contact);
      if(!ordered.has(label))ordered.set(label,[]);
      ordered.get(label).push(contact);
    }
    for(const [label,records] of ordered)bar(stages,label,records,list.length);
    breakdown('Position status',c=>c.position_status);
    root.append(standard);
    if(demo){queue(list,edit);root.append(queueBox)}
    if(demo)root.append(element('p','Protected snapshot · Personal follow-up details are private.'));
   }else{
    const done=list.filter(reported);
    metric('Reported',done);metric('Not reported',list.filter(c=>!reported(c)));metric('Reported share',done,list.length);
    const p=panel('Weekly reporting','Unreported contacts are not necessarily due this week. Check the submitted reports before taking action.');
    p.append(button('Open Weekly Report History',()=>document.querySelector('[data-target="weeklyReportHistorySection"]')?.click()));
    breakdown('Reporting status',c=>reported(c)?'Reported':'Not reported');
   }
  }
 }
 draw();
}