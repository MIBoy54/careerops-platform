const make=(tag,text)=>{
 const el=document.createElement(tag);
 el.textContent=text;
 return el;
};
export function groups({today,rows}){
 const current=rows.filter(r=>r.day===today);
 return [
  ['Received',current],
  ...['Updated','Verified'].map(label=>[label,current.filter(r=>r.result===label)]),
  ...['Rejected','AI / Automated Screening','Technical Assessment'].map(label=>[label,current.filter(r=>r.kind===label)]),
  ['Interview invitations',current.filter(r=>r.kind.endsWith(' Interview'))],
  ['Unmatched',current.filter(r=>r.result==='Unmatched Records')],
  ['Pending across all dates',rows.filter(r=>!r.filed||!['Verified','Updated'].includes(r.result))]
 ];
}
export function sample(){
 const base={day:'Example',source:'Job board',mailbox:'Outlook',reviewer:'Gabe',filed:true};
 return {today:'Example',rows:[
  {...base,employer:'Sample Company A',role_name:'Test Lead',kind:'Technical Assessment',result:'Updated'},
  {...base,employer:'Sample Company B',kind:'Application confirmation',result:'Unmatched Records'}
 ]};
}
export function feedbackPanel(demo){
 const panel=make('section','');
 panel.className='dashPanel';
 panel.append(make('h3',demo?'Employer feedback · Fictional examples':'Employer feedback · Today (Central)'));
 const status=make('p','Loading feedback…');
 panel.append(status);
 async function show(){
  try{
   let data;
   if(demo)data=sample();
   else{
    const res=await fetch('/api/employer-feedback',{cache:'no-store'});
    if(!res.ok)throw Error();
    data=await res.json();
   }
   const sets=groups(data);
   status.textContent=data.today+' · '+sets[0][1].length+' received · '+sets[1][1].length+' updated · '+sets.at(-1)[1].length+' pending';
   for(const [label,items] of sets){
    if(!items.length)continue;
    const details=make('details','');
    details.append(make('summary',label+' ('+items.length+')'));
    for(const item of items){
     const line=make('p',[item.day,item.employer,item.role_name,item.contact_id&&'#'+item.contact_id,item.kind,item.reason,item.result,item.source,item.mailbox,item.reviewer,!item.filed&&'Filing pending'].filter(Boolean).join(' · '));
     if(!demo&&item.evidence_url){
      const a=make('a','Open message');
      a.href=item.evidence_url;
      a.target='_blank';
      a.rel='noopener noreferrer';
      line.append(' ',a);
     }
     details.append(line);
    }
    panel.append(details);
   }
  }catch{status.textContent='Feedback unavailable. Refresh to retry.'}
 }
 show();
 return panel;
}
