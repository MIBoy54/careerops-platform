import {describe,it,expect,vi} from 'vitest';
import express from 'express';
import {validateMail} from '../../src/mailValidation.js';
import {normalizeMail,gmailRaw,submitMail,mountOutboundMail} from '../../src/outboundMail.js';
const draft=()=>({provider:'outlook',company:'Synthetic Company',role:'QA Lead',sender:'owner@example.com',to:'recruiter@example.com',subject:'Following up',message:'Hello, any update?',recipientVerified:true,attachments:[]});
describe('outbound review validation',()=>{
 it('requires the recipient decision and all message context',()=>{
  expect(validateMail(draft())).toEqual({});
  expect(Object.keys(validateMail({}))).toEqual(expect.arrayContaining(['provider','company','role','to','recipientVerified','subject','message']));
  expect(validateMail({...draft(),to:'board',recipientVerified:false})).toHaveProperty('to');
 });
 it('rejects header injection and missing or misrepresented attachments',()=>{
  for(const value of ['a@example.com\r\nBcc: other@example.com','a@example.com,b@example.com'])expect(validateMail({...draft(),to:value}).to).toBeTruthy();
  expect(validateMail({...draft(),subject:'Hi\r\nBcc: other@example.com'}).subject).toBeTruthy();
  expect(validateMail({...draft(),message:'Please see my attached resume.'}).attachments).toBeTruthy();
  expect(normalizeMail({...draft(),attachments:[{name:'resume.txt',size:100,content:'SGk=',type:'text/plain'}]}).errors.attachments).toBeTruthy();
 });
 it('builds UTF-8 Gmail MIME and fixed provider requests with the exact reviewed attachment',async()=>{
  const d={...draft(),provider:'gmail',subject:'Résumé follow-up',message:'Attached is my résumé.',attachments:[{name:'résumé.txt',size:2,type:'text/plain',content:'SGk='}]};
  expect(normalizeMail(d).errors).toEqual({});const raw=Buffer.from(gmailRaw(d),'base64url').toString();
  expect(raw).toContain('To: recruiter@example.com');expect(raw).toContain('filename*=UTF-8\'\'r%C3%A9sum%C3%A9.txt');expect(raw).toContain('SGk=');
  const request=vi.fn(async()=>new Response(JSON.stringify({id:'provider-message-id'}),{status:200}));
  expect(await submitMail(d,'synthetic-token',request)).toEqual({providerId:'provider-message-id'});
  expect(request.mock.calls[0][0]).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  const outlook=vi.fn(async()=>new Response(null,{status:202}));await submitMail({...d,provider:'outlook'},'synthetic-token',outlook);
  const body=JSON.parse(outlook.mock.calls[0][1].body);expect(body.message.attachments[0].contentBytes).toBe('SGk=');expect(body.saveToSentItems).toBe(true);
 });
});
async function fixture({production=true,enabled=true,role='admin',request}={}){
 const row={payload:JSON.stringify(draft()),state:'ready',current:1};
 const pool={execute:vi.fn(async(sql,args)=>{
  if(sql.startsWith('SELECT payload'))return [[{...row}]];
  if(sql.includes("SET state='sending'")){if(row.state!=='ready')return [{affectedRows:0}];row.state='sending';return [{affectedRows:1}];}
  if(sql.includes("SET state='submitted'")){row.state='submitted';return [{affectedRows:1}];}
  if(sql.includes("SET state='unknown'")){row.state='unknown';return [{affectedRows:1}];}
  throw Error('Unexpected query');
 })};
 const app=express();app.use(express.json());app.use((req,res,next)=>{req.session={user:{id:1,role}};next();});
 const guard=(req,res,next)=>req.session.user.role==='admin'?next():res.sendStatus(403);
 mountOutboundMail(app,{pool,production,requireAdmin:guard,env:{MAIL_SEND_ENABLED:String(enabled),MAIL_MS_CLIENT_ID:'registered-client'},request});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 const post=(path,data,origin=base)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(data)});
 return {row,pool,post,close:()=>new Promise(r=>server.close(r))};
}
const send=()=>({reviewId:'11111111-1111-4111-8111-111111111111',provider:'outlook',token:'synthetic-token-not-a-real-credential',approved:true});
describe('actual outbound route boundaries',()=>{
 it('blocks guests, DEMO, unconfigured sending and cross-origin requests without touching providers',async()=>{
  for(const options of [{role:'guest'},{production:false},{enabled:false}]){const request=vi.fn(),f=await fixture({...options,request});try{expect((await f.post('/api/mail/send',send())).status).toBe(options.enabled===false?409:403);expect(request).not.toHaveBeenCalled();}finally{await f.close();}}
  const request=vi.fn(),f=await fixture({request});try{expect((await f.post('/api/mail/send',send(),'https://other.example')).status).toBe(403);expect(request).not.toHaveBeenCalled();}finally{await f.close();}
 });
 it('rejects incomplete messages before creating a review or contacting a provider',async()=>{
  const request=vi.fn(),f=await fixture({request});try{const r=await f.post('/api/mail/review',{provider:'outlook'});expect(r.status).toBe(400);expect((await r.json()).errors).toHaveProperty('to');expect(f.pool.execute).not.toHaveBeenCalled();expect(request).not.toHaveBeenCalled();}finally{await f.close();}
 });
 it('requires explicit approval and the reviewed sender',async()=>{
  const request=vi.fn(async()=>new Response(JSON.stringify({mail:'different@example.com'}))),f=await fixture({request});try{
   expect((await f.post('/api/mail/send',{...send(),approved:false})).status).toBe(400);expect(request).not.toHaveBeenCalled();
   expect((await f.post('/api/mail/send',send())).status).toBe(409);expect(f.row.state).toBe('ready');
  }finally{await f.close();}
 });
 it('submits once and refuses a repeat approval of the same review',async()=>{
  const request=vi.fn(async url=>url.includes('/me?')?new Response(JSON.stringify({mail:'owner@example.com'})):new Response(null,{status:202}));const f=await fixture({request});try{
   const first=await f.post('/api/mail/send',send());expect(first.status).toBe(200);expect((await first.json()).state).toBe('submitted');
   expect((await f.post('/api/mail/send',send())).status).toBe(409);expect(request.mock.calls.filter(([url])=>url.endsWith('/sendMail'))).toHaveLength(1);
  }finally{await f.close();}
 });
 it('records an ambiguous attempt as unknown and never automatically resends',async()=>{
  const request=vi.fn(async url=>{if(url.includes('/me?'))return new Response(JSON.stringify({mail:'owner@example.com'}));throw Error('Network timeout containing PRIVATE');});const f=await fixture({request});try{
   const first=await f.post('/api/mail/send',send());expect(first.status).toBe(502);const result=await first.json();expect(result.state).toBe('unknown');expect(JSON.stringify(result)).not.toContain('PRIVATE');
   expect(f.row.state).toBe('unknown');expect((await f.post('/api/mail/send',send())).status).toBe(409);expect(request.mock.calls.filter(([url])=>url.endsWith('/sendMail'))).toHaveLength(1);
  }finally{await f.close();}
 });
 it('rejects expired reviews and only claims one of simultaneous approvals',async()=>{
  const request=vi.fn(async url=>url.includes('/me?')?new Response(JSON.stringify({mail:'owner@example.com'})):new Response(null,{status:202}));
  const f=await fixture({request});try{
   f.row.current=0;expect((await f.post('/api/mail/send',send())).status).toBe(409);expect(request).not.toHaveBeenCalled();
   f.row.current=1;
   const results=await Promise.all([f.post('/api/mail/send',send()),f.post('/api/mail/send',send())]);
   expect(results.map(r=>r.status).sort()).toEqual([200,409]);
   expect(request.mock.calls.filter(([url])=>url.endsWith('/sendMail'))).toHaveLength(1);
  }finally{await f.close();}
 });

});
