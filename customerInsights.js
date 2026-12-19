import {createHmac} from 'node:crypto'
const relay=token=>createHmac('sha256',token).update('careerops-demowrite-v1').digest('hex')
import {timingSafeEqual} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {requireAdmin} from './src/adminAccess.js'
const pages=['Home','Dashboard','Opportunities','Contact Status','Detail Viewer','Weekly Reports','Featured Recruiters','Talent Network','About','Help','Privacy','Documentation','Feedback','Beta','Tour','System Telemetry']
const states=['Received','Reviewed','Approved','In Development','Testing','Released','Duplicate','Deferred','Declined']
const valid=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/.test(s)
const num=(n,m=100000)=>Number.isInteger(n)&&n>=0&&n<=m
const str=(s,n)=>typeof s==='string'&&s.length<=n
export function mountInsights(app,pool,token){
 const expected=Buffer.from(relay(token))
 const verify=(req,res,next)=>{
  const got=Buffer.from(req.get('X-Insights-Relay')||'')
  if(got.length!==expected.length||!timingSafeEqual(expected,got))return res.sendStatus(403)
  next()
 }
 app.get('/customer-insights',requireAdmin,(req,res)=>res.set('Cache-Control','no-store').sendFile(fileURLToPath(new URL('./insights/admin.html',import.meta.url))))
 for(const f of ['admin.js','style.css','careerops.png','favicon.svg']){
  app.get('/customer-insights/'+f,requireAdmin,(req,res)=>res.sendFile(fileURLToPath(new URL('./insights/'+f,import.meta.url))))
 }
 const local=(req,res,next)=>req.get('origin')==='https://'+req.get('host')&&req.is('application/json')?next():res.sendStatus(403)
 const run=fn=>async(req,res)=>{try{await fn(req,res)}catch{res.sendStatus(503)}}
 app.post('/internal/customer/visit',verify,run(async(req,res)=>{
  const {id,visitor,sid,page,device,source,ms,menus,clicks,rapid,errors,load,startedForm,submitted}=req.body
  const send=status=>res.sendStatus(status)
  if(![id,visitor,sid].every(valid)||!pages.includes(page)||!['Mobile','Desktop'].includes(device)||!['LinkedIn','Direct','Other'].includes(source)||!num(ms,86400000)||![menus,clicks,rapid,errors,load].every(v=>num(v))||![startedForm,submitted].every(v=>num(v,1)))return send(400,{})
  const now=Date.now()
  const update=['seen','ms','menus','clicks','rapid','errors','startedForm','submitted'].map(k=>k+'=IF(visitor=VALUES(visitor) AND sid=VALUES(sid) AND page=VALUES(page),GREATEST('+k+',VALUES('+k+')),'+k+')').join(',')
  await pool.execute('INSERT INTO customer_visits VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE '+update,[id,visitor,sid,page,device,source,now,now,ms,menus,clicks,rapid,errors,load,startedForm,submitted])
  res.json({ok:true})
 }))
 app.post('/internal/customer/feedback',verify,run(async(req,res)=>{
  const {kind,persona,rating,ease,feature,useIt,pay,message,beta,name,email,consent}=req.body
  const send=status=>res.sendStatus(status)
  if(!['Suggestion','Defect','General','Beta'].includes(kind)||!['Job seeker','Recruiter','Hiring manager','Business owner','Other'].includes(persona)||![rating,ease].every(n=>num(n,5))||!pages.includes(feature)||![useIt,pay].every(v=>['Yes','Maybe','No','Skip'].includes(v))||!str(message,1500)||!str(name,80)||!str(email,254)||typeof beta!=='boolean'||typeof consent!=='boolean'||(kind==='Beta'&&!beta)||((beta||email||name||consent)&&(!consent||!/^\S+@\S+\.\S+$/.test(email)))||(!beta&&!message.trim()&&!rating&&!ease))return send(400,{})
  const [result]=await pool.execute('INSERT INTO customer_feedback (created,kind,persona,rating,ease,feature,useIt,pay,message,beta,name,email) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',[Date.now(),kind,persona,rating,ease,feature,useIt,pay,message,+beta,consent?name:null,consent?email:null])
  res.status(201).json({id:result.insertId})
 }))
 app.post('/customer-insights/state',local,requireAdmin,run(async(req,res)=>{
  const {state,id}=req.body
  if(!states.includes(state)||!num(id))return res.sendStatus(400)
  const [result]=await pool.execute('UPDATE customer_feedback SET state=? WHERE id=?',[state,id])
  res.json({ok:result.affectedRows===1})
 }))
 app.post('/customer-insights/report',local,requireAdmin,run(async(req,res)=>{
  const [visits]=await pool.query('SELECT * FROM customer_visits ORDER BY started,id')
  const [feedback]=await pool.query('SELECT * FROM customer_feedback ORDER BY id DESC')
  res.set('Cache-Control','no-store').json({visits,feedback,states})
 }))
}
