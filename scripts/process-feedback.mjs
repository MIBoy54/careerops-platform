import mysql from 'mysql2/promise';
import {processFeedback,safeLink} from '../employerFeedback.js';
const env=process.env;
let db;
try{
 if(env.APP_ENV!=='production'||env.DEMO_MODE==='true'||env.DB_NAME!=='railway'||!env.RAILWAY_PROJECT_ID)throw Error();
 let raw='';
 for await(const part of process.stdin.setEncoding('utf8'))raw+=part;
 const e=JSON.parse(raw);
 if(e.project!==env.RAILWAY_PROJECT_ID)throw Error();
 db=await mysql.createConnection({host:env.DB_HOST,port:env.DB_PORT,user:env.DB_USER,password:env.DB_PASSWORD,database:env.DB_NAME});
 if(e.mode==='lookup'){
  const [rows]=await db.execute(`SELECT id,company,role_title,role_level,location,requisition_id,workflow_version,hiring_stage,position_status,
   DATE_FORMAT(date_contacted,'%Y-%m-%d') applied FROM recruiter_tracker WHERE LOWER(TRIM(company))=LOWER(TRIM(?))`,[e.employer]);
  console.log(JSON.stringify(rows));
 }else if(e.mode==='process'){
  console.log(JSON.stringify(await processFeedback(db,e)));
 }else if(e.mode==='file'&&safeLink(e.url)){
  const args=[e.event_id,e.key.trim()];
  await db.execute('UPDATE employer_feedback SET evidence_url=?,filed_at=COALESCE(filed_at,UTC_TIMESTAMP()) WHERE event_id=? AND message_hash=SHA2(?,256)',[safeLink(e.url),...args]);
  const [[row]]=await db.execute('SELECT event_id,result,filed_at IS NOT NULL filed FROM employer_feedback WHERE event_id=? AND message_hash=SHA2(?,256) AND evidence_url=?',[...args,safeLink(e.url)]);
  if(!row?.filed)throw Error();
  console.log(JSON.stringify(row));
 }else throw Error();
}catch{
 console.error('Feedback processing failed. Verify state before retrying.');
 process.exitCode=1;
}finally{await db?.end()}
