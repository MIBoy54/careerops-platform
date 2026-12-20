import {randomUUID,createHash} from 'node:crypto';
import {validateMail,MAX_ATTACHMENT_BYTES} from './mailValidation.js';
export function normalizeMail(raw){
 const d={provider:raw.provider,company:String(raw.company||'').trim(),role:String(raw.role||'').trim(),to:String(raw.to||'').trim(),sender:String(raw.sender||'').trim().toLowerCase(),subject:String(raw.subject||'').trim(),message:String(raw.message||''),recipientVerified:raw.recipientVerified===true,attachmentRequired:raw.attachmentRequired===true,attachments:[]};
 const errors=validateMail({...d,attachments:raw.attachments});
 if(!/^[^\s<>@,;\r\n]+@[^\s<>@,;\r\n]+\.[^\s<>@,;\r\n]+$/.test(d.sender))errors.sender='Connect and verify the sending mailbox.';
 let bytes=0;
 for(const f of Array.isArray(raw.attachments)?raw.attachments:[]){
  if(typeof f.content!=='string'||f.content.length>3*1024*1024||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(f.content)||typeof f.name!=='string'||!f.name.trim()||f.name.length>180||/[\r\n\x00-\x1f]/.test(f.name)){errors.attachments='An attachment is invalid. Select the file again.';break;}
  const size=Buffer.from(f.content,'base64').length;bytes+=size;
  if(size!==f.size)errors.attachments='Attachment size changed. Select the file again.';
  d.attachments.push({name:f.name,size,type:/^[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+$/.test(f.type||'')?f.type:'application/octet-stream',content:f.content});
 }
 if(bytes>MAX_ATTACHMENT_BYTES)errors.attachments='Attachments must total no more than 2 MB.';
 return {draft:d,errors};
}
export async function mailboxIdentity(provider,token,request=fetch){
 const url=provider==='outlook'?'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName':'https://openidconnect.googleapis.com/v1/userinfo';
 const res=await request(url,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('Mailbox authorization failed');
 const d=await res.json();
 const address=provider==='outlook'?(d.mail||d.userPrincipalName):(d.email_verified===true?d.email:null);
 if(typeof address!=='string'||!address.includes('@'))throw Error('Mailbox identity unavailable');
 return address.toLowerCase();
}
export function gmailRaw(d){
 const boundary='careerops-'+randomUUID();
 const b64=value=>Buffer.from(value,'utf8').toString('base64');
 const wrap=value=>value.match(/.{1,76}/g)?.join('\r\n')||'';
 const words=[];let chunk='';for(const char of d.subject){if(Buffer.byteLength(chunk+char)>42){words.push('=?UTF-8?B?'+b64(chunk)+'?=');chunk='';}chunk+=char;}if(chunk)words.push('=?UTF-8?B?'+b64(chunk)+'?=');
 const headers=['From: '+d.sender,'To: '+d.to,'Subject: '+words.join('\r\n '),'MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="'+boundary+'"',''];
 const parts=['--'+boundary,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap(b64(d.message))];
 for(const f of d.attachments)parts.push('--'+boundary,'Content-Type: '+f.type,'Content-Disposition: attachment; filename*=UTF-8\'\''+encodeURIComponent(f.name),'Content-Transfer-Encoding: base64','',wrap(f.content));
 return Buffer.from([...headers,...parts,'--'+boundary+'--',''].join('\r\n')).toString('base64url');
}
export async function submitMail(d,token,request=fetch){
 const outlook=d.provider==='outlook';
 const body=outlook?{message:{subject:d.subject,body:{contentType:'Text',content:d.message},toRecipients:[{emailAddress:{address:d.to}}],attachments:d.attachments.map(f=>({'@odata.type':'#microsoft.graph.fileAttachment',name:f.name,contentType:f.type,contentBytes:f.content}))},saveToSentItems:true}:{raw:gmailRaw(d)};
 const response=await request(outlook?'https://graph.microsoft.com/v1.0/me/sendMail':'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!response.ok || (outlook&&response.status!==202))throw Error('Submission outcome requires review');
 let providerId=null;
 if(!outlook){const result=await response.json();if(!result.id)throw Error('Submission outcome requires review');providerId=result.id;}
 return {providerId};
}
export function mountOutboundMail(app,{pool,requireAdmin,production,env=process.env,request=fetch}){
 const enabled=()=>production&&env.MAIL_SEND_ENABLED==='true';
 const client=provider=>provider==='outlook'?env.MAIL_MS_CLIENT_ID:provider==='gmail'?env.MAIL_GOOGLE_CLIENT_ID:null;
 const protect=(req,res,next)=>{res.set('Cache-Control','no-store');if(!production)return res.status(403).json({error:'Sending is unavailable in DEMO and test environments.'});return requireAdmin(req,res,next);};
 const origin=(req,res,next)=>req.get('origin')===req.protocol+'://'+req.get('host')?next():res.status(403).json({error:'Same-origin request required.'});
 const ready=(req,res,next)=>enabled()&&client(req.body.provider)?next():res.status(409).json({error:'Configure and connect this mailbox before sending. No email sent.'});
 const tokenValid=token=>typeof token==='string'&&token.length>=20&&token.length<=20000&&!/[\r\n]/.test(token);
 app.get('/api/mail/config',protect,(req,res)=>res.json({enabled:enabled(),clients:{outlook:env.MAIL_MS_CLIENT_ID||null,gmail:env.MAIL_GOOGLE_CLIENT_ID||null}}));
 app.post('/api/mail/identity',protect,origin,ready,async(req,res)=>{
  if(!tokenValid(req.body.token))return res.status(400).json({error:'Connect the mailbox again.'});
  try{return res.json({email:await mailboxIdentity(req.body.provider,req.body.token,request)});}catch{return res.status(401).json({error:'Could not verify this mailbox. No email sent.'});}
 });
 app.post('/api/mail/review',protect,origin,ready,async(req,res)=>{
  const {draft,errors}=normalizeMail(req.body);if(Object.keys(errors).length)return res.status(400).json({error:'Correct the highlighted fields. No email sent.',errors});
  const hash=createHash('sha256').update(JSON.stringify({provider:draft.provider,sender:draft.sender,to:draft.to,subject:draft.subject,message:draft.message,attachments:draft.attachments})).digest('hex');
  const id=randomUUID(),owner=req.session.user.id;
  try{
   await pool.execute("INSERT IGNORE INTO mail_dispatch_reviews (review_id,user_id,payload_hash,review_day,payload,state,expires_at) VALUES (?,?,?,UTC_DATE(),?,'ready',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 10 MINUTE))",[id,owner,hash,JSON.stringify(draft)]);
   const [[row]]=await pool.execute('SELECT review_id,state FROM mail_dispatch_reviews WHERE user_id=? AND payload_hash=? AND review_day=UTC_DATE()',[owner,hash]);
   if(!row||row.state!=='ready')return res.status(409).json({error:'This message already has a submission attempt. Check Sent Items and its status before composing another.'});
   await pool.execute("UPDATE mail_dispatch_reviews SET expires_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 10 MINUTE) WHERE review_id=? AND user_id=? AND state='ready'",[row.review_id,owner]);
   return res.json({reviewId:row.review_id,state:'ready'});
  }catch{return res.status(503).json({error:'Review storage is unavailable. No email sent.'});}
 });
 app.post('/api/mail/send',protect,origin,ready,async(req,res)=>{
  const {reviewId,token,provider,approved}=req.body;
  if(approved!==true||!tokenValid(token)||typeof reviewId!=='string'||!/^[a-f0-9-]{36}$/.test(reviewId))return res.status(400).json({error:'Review and approve the exact message first.'});
  let attempted=false;
  try{
   const [[row]]=await pool.execute('SELECT payload,state,expires_at>UTC_TIMESTAMP() AS current FROM mail_dispatch_reviews WHERE review_id=? AND user_id=?',[reviewId,req.session.user.id]);
   if(!row||row.state!=='ready'||!row.current)return res.status(409).json({error:'Review expired or this send was already attempted. Check Sent Items before retrying.'});
   const d=JSON.parse(row.payload);
   if(d.provider!==provider||d.sender!==await mailboxIdentity(provider,token,request))return res.status(409).json({error:'The mailbox changed. Review the message again. No email sent.'});
   if(Object.keys(normalizeMail(d).errors).length)return res.status(400).json({error:'Stored review is invalid. No email sent.'});
   const [claim]=await pool.execute("UPDATE mail_dispatch_reviews SET state='sending',attempted_at=UTC_TIMESTAMP() WHERE review_id=? AND user_id=? AND state='ready' AND expires_at>UTC_TIMESTAMP()",[reviewId,req.session.user.id]);
   if(claim.affectedRows!==1)return res.status(409).json({error:'This send was already attempted. Do not retry without checking Sent Items.'});
   attempted=true;
   const result=await submitMail(d,token,request);
   await pool.execute("UPDATE mail_dispatch_reviews SET state='submitted',provider_id=?,submitted_at=UTC_TIMESTAMP() WHERE review_id=?",[result.providerId,reviewId]);
   return res.json({state:'submitted',message:'Submitted to '+(provider==='outlook'?'Outlook':'Gmail')+'. Check Sent Items. Delivery is not yet confirmed; the follow-up schedule has not been changed.'});
  }catch{
   if(attempted){try{await pool.execute("UPDATE mail_dispatch_reviews SET state='unknown' WHERE review_id=? AND state='sending'",[reviewId]);}catch{}return res.status(502).json({state:'unknown',error:'Send status unknown. Check Sent Items before retrying. No automatic resend will occur.'});}
   return res.status(503).json({error:'Mailbox or review storage unavailable. No email sent.'});
  }
 });
}
