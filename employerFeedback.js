import {createHash} from 'node:crypto';
const stages=['Submitted','AI / Automated Screening','Recruiter Interview','HR Interview','Technical Assessment','1st Interview','2nd Interview','3rd Interview','Final Interview'];
const decisions=['Rejected','Position Filled','Position Canceled','On-hold','Offer Received'];
const reasons=['Other candidates selected','Experience mismatch','Technical qualifications','Compensation mismatch','Location restrictions','Internal candidate selected','Position filled','Position canceled','Security clearance requirements','Automated rejection — reason unspecified','Other / Unknown'];
const norm=x=>String(x||'').trim().toLowerCase().replace(/\s+/g,' ');
export function classify(e,rows){
 if(!norm(e.role)&&!norm(e.req))return 'Unmatched Records';
 if(!rows.length)return 'Unmatched Records';
 if(rows.length>1)return 'Multiple Matches';
 const c=rows[0];
 if(c.id!==e.id||c.workflow_version!==e.version||e.ambiguous||e.day<c.applied||e.day<c.responded||(c.newer&&e.kind!=='Application confirmation'))return 'Needs review';
 if(e.kind==='Application confirmation')return c.hiring_stage==='Applied'?'Verified':'Needs review';
 if(![...stages,...decisions].includes(e.kind))return 'Needs review';
 if(c.position_status===e.kind||c.hiring_stage===e.kind)return 'Verified';
 if(!['Awaiting Decision','Ghosted','On-hold'].includes(c.position_status))return 'Needs review';
 if(stages.includes(e.kind)&&(!['Applied',...stages].includes(c.hiring_stage)||c.position_status==='On-hold'||c.hiring_stage==='Offer Letter'||stages.indexOf(c.hiring_stage)>stages.indexOf(e.kind)))return 'Needs review';
 return 'Updated';
}
export function safeLink(value){
 try{
  const u=new URL(value);
  if(u.protocol==='https:'&&!u.username&&!u.password&&['outlook.live.com','outlook.office.com','mail.google.com'].includes(u.hostname))return u.href;
 }catch{}
 return null;
}
export async function processFeedback(db,e){
 if(!e.key?.trim()||!norm(e.employer)||!e.source||!['Outlook','Gmail'].includes(e.mailbox)||!['Gabe','Dot','Bruce'].includes(e.reviewer)||!safeLink(e.url))throw Error('Invalid evidence');
 const when=new Date(e.received);
 if(when>Date.now()+60000)throw Error('Future receipt');
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(when);
 const stamp=when.toISOString().slice(0,19).replace('T',' ');
 const hash=createHash('sha256').update(e.key.trim()).digest('hex');
 await db.beginTransaction();
 try{
  const [prior]=await db.execute('SELECT event_id,result FROM employer_feedback WHERE message_hash=?',[hash]);
  if(prior.length){await db.rollback();return {...prior[0],duplicate:true}}
  const [all]=await db.execute(`SELECT id,role_title,role_level,location,requisition_id,hiring_stage,position_status,workflow_version,
   DATE_FORMAT(date_contacted,'%Y-%m-%d') applied,DATE_FORMAT(last_response_date,'%Y-%m-%d') responded,
   entered_by,reported_to_unemployment,stage_entered_at > ? newer
   FROM recruiter_tracker WHERE LOWER(TRIM(company))=? FOR UPDATE`,[stamp,norm(e.employer)]);
  const rows=all.filter(c=>e.req?norm(c.requisition_id)===norm(e.req):norm(c.role_title||c.role_level)===norm(e.role));
  const c=rows.length===1?rows[0]:null;
  if(c){
   const [later]=await db.execute('SELECT event_id FROM employer_feedback WHERE contact_id=? AND received_at>? LIMIT 1',[c.id,stamp]);
   if(later.length)c.newer=1;
  }
  const conflict=c&&((e.location&&norm(c.location)!==norm(e.location))||(e.req&&e.role&&norm(c.role_title||c.role_level)!==norm(e.role)));
  const result=classify({...e,day,ambiguous:e.ambiguous||conflict},rows);
  const reason=e.kind==='Rejected'?(reasons.includes(e.reason)?e.reason:'Other / Unknown'):null;
  let after=c;
  if(result==='Updated'){
   const patch={updated_by:e.reviewer,last_response_date:day};
   if(stages.includes(e.kind)){
    patch.hiring_stage=e.kind;
    patch.position_status='Awaiting Decision';
    patch.next_action=e.next||'Review invitation';
   }else{
    patch.position_status=e.kind;
    if(['Rejected','Position Filled','Position Canceled'].includes(e.kind)){
     patch.next_action=null;patch.follow_up_date=null;
    }else patch.next_action=e.kind==='Offer Received'?'Review offer with Bruce':'Review hold';
   }
   const note=[day,e.source,e.kind,reason].filter(Boolean).join(' · ');
   const [r]=await db.query("UPDATE recruiter_tracker SET ?,notes=CONCAT_WS(CHAR(10),NULLIF(notes,''),?) WHERE id=? AND workflow_version=?",[patch,note,c.id,c.workflow_version]);
   if(r.affectedRows!==1)throw Error('Stale record');
   const [saved]=await db.execute("SELECT hiring_stage,position_status,entered_by,reported_to_unemployment,workflow_version,DATE_FORMAT(date_contacted,'%Y-%m-%d') applied, DATE_FORMAT(last_response_date,'%Y-%m-%d') responded FROM recruiter_tracker WHERE id=?",[c.id]);
   after=saved[0];
   if(after.position_status!==patch.position_status||after.hiring_stage!==(patch.hiring_stage||c.hiring_stage)||after.responded!==day||['entered_by','reported_to_unemployment','applied'].some(k=>c[k]!==after[k]))throw Error('Verification failed');
  }
  const state=x=>x?JSON.stringify({stage:x.hiring_stage,status:x.position_status,version:x.workflow_version,response:x.responded}):null;
  const [log]=await db.query('INSERT INTO employer_feedback SET ?',{message_hash:hash,contact_id:c?.id||null,employer:e.employer,role_name:e.role||'',kind:e.kind,reason,result,reviewer:e.reviewer,source:e.source,mailbox:e.mailbox,evidence_url:e.url,received_at:stamp,day_ct:day,before_state:state(c),after_state:state(after)});
  await db.commit();
  return {event_id:log.insertId,result,id:c?.id};
 }catch(err){await db.rollback();throw err}
}


export function mountFeedback(app,pool,requireAdmin){
 app.get('/api/employer-feedback',requireAdmin,async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date());
  try{
   const [rows]=await pool.execute(`SELECT contact_id,employer,role_name,kind,reason,result,reviewer,source,mailbox,evidence_url,
    DATE_FORMAT(day_ct,'%Y-%m-%d') day, filed_at IS NOT NULL filed
    FROM employer_feedback WHERE day_ct=? OR filed_at IS NULL OR result NOT IN ('Verified','Updated')
    ORDER BY received_at DESC`,[today]);
   res.json({today,rows:rows.map(r=>({...r,evidence_url:safeLink(r.evidence_url)}))});
  }catch{res.status(503).json({error:'Feedback unavailable'})}
 });
}
