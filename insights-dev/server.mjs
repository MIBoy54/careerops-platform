import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const dir=new URL('./',import.meta.url)
const port=Number(process.env.INSIGHTS_PORT||4187)
const host='127.0.0.1:'+port
const key=randomBytes(16).toString('hex')
const db=new DatabaseSync(process.env.INSIGHTS_TEST==='1'?':memory:':fileURLToPath(new URL('local.sqlite',dir)))
db.exec(`CREATE TABLE IF NOT EXISTS visits(id TEXT PRIMARY KEY,visitor TEXT,sid TEXT,page TEXT,device TEXT,source TEXT,started INTEGER,seen INTEGER,ms INTEGER,menus INTEGER,clicks INTEGER,rapid INTEGER,errors INTEGER,load INTEGER,startedForm INTEGER,submitted INTEGER);
CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY,created INTEGER,kind TEXT,persona TEXT,rating INTEGER,ease INTEGER,feature TEXT,useIt TEXT,pay TEXT,message TEXT,beta INTEGER,state TEXT DEFAULT 'Received');
CREATE TABLE IF NOT EXISTS optins(id INTEGER PRIMARY KEY,name TEXT,email TEXT);`)
const pages=['Home','Dashboard','Opportunities','Contact Status','Detail Viewer','Weekly Reports','Featured Recruiters','Talent Network','About','Help','Privacy','Documentation','Feedback','Beta','Tour']
const states=['Received','Reviewed','Approved','In Development','Testing','Released','Duplicate','Deferred','Declined']
db.exec('CREATE TABLE IF NOT EXISTS sample_contacts(id INTEGER PRIMARY KEY,company TEXT,role TEXT,stage TEXT)')
const sessions=new Map()
const assets={'/favicon.svg':'favicon.svg','/careerops.png':'careerops.png','/demo':'index.html','/dev':'switch.html','/prod':'prod.html','/prod.js':'prod.js','/':'index.html','/admin':'admin.html','/style.css':'style.css','/app.js':'app.js','/admin.js':'admin.js','/track.js':'track.js'}
const limits=new Map()
const valid=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/.test(s)
const num=(n,m=100000)=>Number.isInteger(n)&&n>=0&&n<=m
const str=(s,n)=>typeof s==='string'&&s.length<=n
const bridge=process.env.INSIGHTS_INTEGRATED==='1'?await (await import('./integration.mjs')).integration():null
if(bridge)Object.assign(assets,{'/workbench.js':'workbench.js','/workspace.css':'workspace.css'})
const server=createServer(async(req,res)=>{
 const path=req.url.split('?')[0]
 const send=(status,x)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(x))}
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
 res.setHeader('Referrer-Policy','no-referrer')
 if(req.headers.host!==host)return send(403,{})
 try{
 const token=req.headers.cookie?.match(/(?:^|; *)devSession=([a-f0-9]+)/)?.[1]
 const auth=sessions.get(token)>Date.now()
 if(bridge?.(req,res,path,auth))return
 if(bridge&&path==='/prod'&&auth){res.writeHead(302,{Location:'/work'});return res.end()}
 if(bridge&&path==='/workspace')return send(404,{})
 if(req.method==='GET'&&Object.hasOwn(assets,path)){
  const f=path==='/prod'&&!auth?'signin.html':assets[path]
  res.setHeader('Content-Type',({'html':'text/html',js:'text/javascript',css:'text/css',png:'image/png',svg:'image/svg+xml'})[f.split('.').pop()]+'; charset=utf-8')
  if(bridge&&f==='index.html')return res.end(readFileSync(new URL(f,dir),'utf8').replace('<html lang="en">','<html lang="en" data-integrated>'))
  return res.end(readFileSync(new URL(f,dir)))
 }
 if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return send(403,{})
 let raw=''
 req.setEncoding('utf8')
 for await(const part of req){raw+=part;if(raw.length>8192)return send(413,{})}
 const b=JSON.parse(raw),now=Date.now()
 if(path==='/signin'){
  if(b.code!==key)return send(401,{})
  const id=randomBytes(32).toString('hex')
  sessions.set(id,now+3600000)
  res.setHeader('Set-Cookie','devSession='+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600')
  return send(200,{ok:true})
 }
 if(path==='/signout'){
  sessions.delete(token)
  res.setHeader('Set-Cookie','devSession=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')
  return send(200,{ok:true})
 }
 if(path==='/visit'){
  const {id,visitor,sid,page,device,source,ms,menus,clicks,rapid,errors,load,startedForm,submitted}=b
  if(![id,visitor,sid].every(valid)||!pages.includes(page)||!['Mobile','Desktop'].includes(device)||!['LinkedIn','Direct','Other'].includes(source)||!num(ms,86400000)||![menus,clicks,rapid,errors,load].every(v=>num(v))||![startedForm,submitted].every(v=>num(v,1)))return send(400,{})
  db.prepare(`INSERT INTO visits VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET seen=excluded.seen,ms=max(ms,excluded.ms),menus=max(menus,excluded.menus),clicks=max(clicks,excluded.clicks),rapid=max(rapid,excluded.rapid),errors=max(errors,excluded.errors),startedForm=max(startedForm,excluded.startedForm),submitted=max(submitted,excluded.submitted)
  WHERE visitor=excluded.visitor AND sid=excluded.sid AND page=excluded.page`).run(id,visitor,sid,page,device,source,now,now,ms,menus,clicks,rapid,errors,load,startedForm,submitted)
  return send(200,{ok:true})
 }
 if(path==='/feedback'){
  const {kind,persona,rating,ease,feature,useIt,pay,message,beta,name,email,consent}=b
  if(!['Suggestion','Defect','General','Beta'].includes(kind)||!['Job seeker','Recruiter','Hiring manager','Business owner','Other'].includes(persona)||![rating,ease].every(n=>num(n,5))||!pages.includes(feature)||![useIt,pay].every(v=>['Yes','Maybe','No','Skip'].includes(v))||!str(message,1500)||!str(name,80)||!str(email,254)||typeof beta!=='boolean'||typeof consent!=='boolean'||(kind==='Beta'&&!beta)||((beta||email||name||consent)&&(!consent||!/^\S+@\S+\.\S+$/.test(email)))||(!beta&&!message.trim()&&!rating&&!ease))return send(400,{})
  if((limits.get('last')||0)>now-1500)return send(429,{})
  db.exec('BEGIN')
  try{
   const id=db.prepare('INSERT INTO feedback(created,kind,persona,rating,ease,feature,useIt,pay,message,beta) VALUES(?,?,?,?,?,?,?,?,?,?)').run(now,kind,persona,rating,ease,feature,useIt,pay,message,+beta).lastInsertRowid
   if(consent)db.prepare('INSERT INTO optins VALUES(?,?,?)').run(id,name,email)
   db.exec('COMMIT');limits.set('last',now);return send(201,{id})
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 if(!auth&&req.headers.authorization!=='Bearer '+key)return send(401,{})
 if(path==='/workspace'){
  if(b.save){
   if(!str(b.company,100)||!b.company.trim()||!str(b.role,100)||!b.role.trim()||!['Applied','Submitted','Recruiter Interview','HR Interview','Technical Assessment','AI / Automated Screening','1st Interview','2nd Interview','3rd Interview','Final Interview','Offer Letter'].includes(b.stage))return send(400,{})
   if(b.id){
    if(!num(b.id)||db.prepare('UPDATE sample_contacts SET company=?,role=?,stage=? WHERE id=?').run(b.company,b.role,b.stage,b.id).changes!==1)return send(409,{})
   }else db.prepare('INSERT INTO sample_contacts(company,role,stage) VALUES(?,?,?)').run(b.company,b.role,b.stage)
  }
  return send(200,{contacts:db.prepare('SELECT * FROM sample_contacts ORDER BY id DESC').all(),feedback:db.prepare('SELECT count(*) n FROM feedback').get().n,uptime:Math.floor(process.uptime())})
 }
 if(path==='/state'&&states.includes(b.state)&&num(b.id)){
  return send(200,{ok:db.prepare('UPDATE feedback SET state=? WHERE id=?').run(b.state,b.id).changes===1})
 }
 if(path==='/report'){
  const visits=db.prepare('SELECT * FROM visits ORDER BY started,rowid').all()
  const feedback=db.prepare('SELECT * FROM feedback LEFT JOIN optins USING(id) ORDER BY id DESC').all()
  return send(200,{visits,feedback,states})
 }
 return send(404,{})
 }catch{return send(400,{})}
})
server.listen(port,'127.0.0.1',async()=>{
 if(bridge&&process.env.INSIGHTS_DESKTOP==='1'){
  const {writeFileSync}=await import('node:fs')
  const {homedir}=await import('node:os')
  const {join}=await import('node:path')
  writeFileSync(join(homedir(),'.codex','careerops-dev-login.txt'),'DEV http://'+host+'  /admin login code '+key,{mode:0o600})
 }else console.log('DEV http://'+host+'  /admin login code',key)
})
