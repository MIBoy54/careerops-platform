import {schedule,today} from './followUp.js';
const dates=['expected_decision_date','follow_up_override','last_verified_date','last_response_date'];
const editable=[...dates,'application_source','industry_source','strategic_fit_score','next_action','role_title','requisition_id'];
export const extraSelect = [...editable,'updated_by','last_follow_up_date','follow_up_count','ghosted_date','hold_date','workflow_version','stage_entered_at','legacy_contact_anchor'].map(k=>
 dates.includes(k)||k.endsWith('_date')||k==='legacy_contact_anchor' ? "DATE_FORMAT("+k+", '%Y-%m-%d') AS "+k:k).join(',');
export function validateExtras(body){
 for(const k of editable){
   if(!Object.hasOwn(body,k)) continue;
   let value=body[k];
   if(value===''||value==null){body[k]=null;continue}
   if(k==='strategic_fit_score'){
    if(!/^([0-9]{1,2}|100)$/.test(String(value))) return 'Fit must be an integer from 0 to 100';
    body[k]=Number(value);continue;
   }
   if(typeof value!=='string'||value.length>(['industry_source','next_action'].includes(k)?4000:255))return 'Invalid '+k;
   if(dates.includes(k)){
     const d=new Date(value+'T00:00:00Z');
     if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==value||value<'1000-01-01'||(['last_response_date','last_verified_date'].includes(k)&&value>today()))return 'Invalid '+k;
   }
 }
}
export function extras(req,create=false){
 const b=req.body;
 const x=Object.fromEntries(editable.filter(k=>Object.hasOwn(b,k)).map(k=>[k,b[k]]));
 x.updated_by=String(req.session.user.full_name||req.session.user.id).slice(0,64);
 if(create&&b.position_status==='On-hold')x.hold_date=today();
 if(create&&b.position_status==='Ghosted')x.ghosted_date=today();
 return x;
}
const central=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'});
export async function plans(pool,rows){
 const [rules]=await pool.query('SELECT * FROM follow_up_rules');
 const now=today();
 for(const c of rows){
   if(c.stage_entered_at)c.stage_day=central.format(c.stage_entered_at);
   c.follow_up_status=schedule(c,rules,now);
   if(c.hiring_stage?.includes('Interview')&&c.interview_date&&c.position_status==='Awaiting Decision'){
     const age=(Date.parse(now)-Date.parse(c.interview_date))/86400000;
     c.follow_up_status.thank_you=age>=0&&age<=1;
   }
   c.next_follow_up_date=c.follow_up_status.due;
 }
 return rows;
}
export async function refresh(pool){
 const [rows]=await pool.query("SELECT id,hiring_stage,position_status,DATE_FORMAT(interview_date,'%Y-%m-%d') interview_date,"+extraSelect+" FROM recruiter_tracker WHERE position_status IN ('Awaiting Decision','On-hold')");
 await plans(pool,rows);
 let count=0;
 for(const c of rows){
  if(c.follow_up_status.state!=='Ghosted')continue;
  const [r]=await pool.query("UPDATE recruiter_tracker SET position_status='Ghosted',ghosted_date=?,updated_by='CareerOps' WHERE id=? AND workflow_version=? AND position_status=?", [today(),c.id,c.workflow_version,c.position_status]);
  count+=r.affectedRows;
 }
 return count;
}
