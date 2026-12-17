const central = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'});
export const today = () => central.format(new Date());
export const closed = ['Rejected','Closed','Position Closed','Position Filled','Position Canceled','Withdrawn','Offer Declined','Offer Rescinded','Offer Accepted','Accepted','Hired'];
export function shift(day,n) {
  const d = new Date(day+'T12:00:00Z');
  while(n>0){
    d.setUTCDate(d.getUTCDate()+1);
    if(d.getUTCDay()%6) n--;
  }
  return d.toISOString().slice(0,10);
}
export function schedule(c,rules,now=today()){
  const status=c.position_status, stage=c.hiring_stage;
  const result=(state,due=null,limit=null)=>({state,due,limit});
  if(closed.includes(status)) return result('Closed');
  if(status==='Ghosted') return result('Ghosted');
  const hold=status==='On-hold';
  const offer=status==='Offer Received'||stage==='Offer Letter';
  const rule=rules.find(r=>r.stage===(hold?'On-hold':stage));
  if(hold&&!c.hold_date&&!c.expected_decision_date&&!c.follow_up_override)return result("Needs review");
  const fallback=stage==='Applied'&&!hold&&!c.stage_day?c.legacy_contact_anchor:null;
  const base=[c.stage_day,fallback,c.last_response_date,hold?c.hold_date:null,
    !hold&&stage?.includes('Interview')?c.interview_date:null].filter(Boolean).sort().pop();
  const override=c.follow_up_override||c.expected_decision_date;
  if(!offer && (!rule||(!base&&!override)||(!hold&&status!=='Awaiting Decision')))
    return result('Needs review');
  const count=Number(c.follow_up_count||0);
  const anchor=override||base;
  const limit=offer?null:shift(anchor,rule.ghost_days-(override?rule.first_days:0));
  if(limit && now>=limit) return result('Ghosted',null,limit);
  if(!offer&&count>=2&&!override) return result('Monitoring',null,limit);
  const early=c.strategic_fit_score>=90?1:0;
  let due=override||(offer?(base||now):shift(base,(count?rule.second_days:rule.first_days)-early));
  if(!override&&!offer&&c.last_follow_up_date && due<=c.last_follow_up_date)
    due=shift(c.last_follow_up_date,1);
  if(c.strategic_fit_score!=null&&c.strategic_fit_score<70&&count&&!offer)
    return result('Review before outreach',due,limit);
  return result(now===due?'Due today':now>due?(now>=shift(due,3)?'Escalated':'Overdue'):
    shift(now,1)>=due?'Due soon':'Current',due,limit);
}
