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
export function feedbackPanel(demo){
 const panel=make('section','');
 panel.className='dashPanel';
 panel.append(make('h3',demo?'Employer feedback · Snapshot':'Employer feedback · Today (Central)'));
 const status=make('p','Loading feedback…');
 panel.append(status);
 async function show(){
  try{
   const res=await fetch('/api/employer-feedback',{cache:'no-store'});
   if(!res.ok)throw Error();
   const data=await res.json();
   if(demo){
    const labels={received:'Received',updated:'Updated',verified:'Verified',rejected:'Rejected',screening:'AI / Automated Screening',assessment:'Technical Assessment',interviews:'Interview invitations',unmatched:'Unmatched',pending:'Pending across all dates'};
    status.textContent=data.day+' (Central) · captured '+new Date(data.capturedAt).toLocaleString('en-US',{timeZone:'America/Chicago'})+' Central';
    for(const [key,label] of Object.entries(labels))panel.append(make('p',label+': '+data.counts[key]));
    panel.append(make('p','Processed feedback only. Categories overlap; mailbox coverage is reviewed separately.'));
    return;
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
