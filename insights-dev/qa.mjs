import {readFileSync} from 'node:fs'
import {requireAdmin} from '../src/adminAccess.js'
import {protectSnapshot,snapshotBusinessRead} from '../src/demoSnapshot.js'
const pages=['Home','Dashboard','Opportunities','Contact Status','Detail Viewer','Weekly Reports','Featured Recruiters','Talent Network','About','Help','Privacy','Documentation','Feedback','Beta','Tour']
const states=['Received','Reviewed','Approved','In Development','Testing','Released','Duplicate','Deferred','Declined']
const valid=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/.test(s)
const num=(n,m=100000)=>Number.isInteger(n)&&n>=0&&n<=m
const str=(s,n)=>typeof s==='string'&&s.length<=n
const asset=name=>readFileSync(new URL(name,import.meta.url))
const shell=readFileSync(new URL('../ui/index.html',import.meta.url),'utf8')
 .replace('<head>','<head><link rel="icon" href="/favicon.svg">')
 .replace('</head>','<link rel="stylesheet" href="/workspace.css"></head>')
 .replace(/<script>.*?<\/script>/g,'')
 .replace(/<script type="module" src="\/src\/app.js[^"]*"><\/script>/,'<script type="module" src="/workbench.js"></script><script type="module" src="/src/app.js"></script>')

export function mountQA(app,pool){
 const sample=protectSnapshot({capturedAt:new Date().toISOString(),contacts:['Applied','Submitted','HR Interview'].map((hiring_stage,i)=>({id:i+1,company:'Sample Company '+(i+1),role_level:'QA Lead',hiring_stage,position_status:'Awaiting Decision',date_contacted:new Date().toISOString().slice(0,10)})),reports:[],links:[]})
 app.get(['/','/index.html','/dev','/prod'],(req,res)=>res.redirect(req.session.user?'/work':'/login.html'))
 app.get(['/work','/explore'],(req,res)=>{
  if(req.path==='/work'&&!req.session.user)return res.redirect('/login.html')
  res.set('Cache-Control','no-store').type('html').send(shell)
 })
 app.get('/demo',(req,res)=>res.type('html').send(asset('index.html').toString().replace('<html lang="en">','<html lang="en" data-integrated>').replaceAll('DEV','QA')))
 app.get('/admin',requireAdmin,(req,res)=>res.redirect('/customer-insights'))
 app.get('/customer-insights',requireAdmin,(req,res)=>res.set('Cache-Control','no-store').type('html').send(asset('../insights/admin.html').toString().replaceAll('PROD','QA')))
 for(const file of ['favicon.svg','careerops.png','style.css','workspace.css','workbench.js','track.js','admin.js','app.js']){
  app.get('/'+file,(req,res)=>{
   const raw=asset(file)
   res.type(file.split('.').pop()).send(file.endsWith('.js')?raw.toString().replaceAll('DEV preview','QA preview').replace('Local sample','QA sample').replace('local preview','QA preview'):raw)
  })
 }
 app.use('/guest',(req,res)=>{
  if(req.method!=='GET')return res.sendStatus(403)
  if(req.path==='/api/auth/me')return res.json({user:{id:0,role:'guest',full_name:'QA guest'},app_env:'demo'})
  if(['/api/network/talent','/api/network/recruiters'].includes(req.path))return res.json({editable:false,people:[]})
  req.demoSnapshot=sample
  return snapshotBusinessRead(req,res,()=>res.sendStatus(403))
 })
 const local=(req,res,next)=>req.get('origin')==='https://'+req.get('host')&&req.is('application/json')?next():res.sendStatus(403)
 const run=fn=>async(req,res)=>{try{await fn(req,res)}catch{res.sendStatus(503)}}
 app.post('/signout',local,(req,res)=>req.session.destroy(err=>res.status(err?500:200).json({ok:!err})))
 app.post('/visit',local,run(async(req,res)=>{
  const {id,visitor,sid,page,device,source,ms,menus,clicks,rapid,errors,load,startedForm,submitted}=req.body
  const send=status=>res.sendStatus(status)
  if(![id,visitor,sid].every(valid)||!pages.includes(page)||!['Mobile','Desktop'].includes(device)||!['LinkedIn','Direct','Other'].includes(source)||!num(ms,86400000)||![menus,clicks,rapid,errors,load].every(v=>num(v))||![startedForm,submitted].every(v=>num(v,1)))return send(400,{})
  const now=Date.now()
  const update=['seen','ms','menus','clicks','rapid','errors','startedForm','submitted'].map(k=>k+'=IF(visitor=VALUES(visitor) AND sid=VALUES(sid) AND page=VALUES(page),GREATEST('+k+',VALUES('+k+')),'+k+')').join(',')
  await pool.execute('INSERT INTO qa_visits VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE '+update,[id,visitor,sid,page,device,source,now,now,ms,menus,clicks,rapid,errors,load,startedForm,submitted])
  res.json({ok:true})
 }))
 app.post('/feedback',local,run(async(req,res)=>{
  const {kind,persona,rating,ease,feature,useIt,pay,message,beta,name,email,consent}=req.body
  const send=status=>res.sendStatus(status)
  if(!['Suggestion','Defect','General','Beta'].includes(kind)||!['Job seeker','Recruiter','Hiring manager','Business owner','Other'].includes(persona)||![rating,ease].every(n=>num(n,5))||!pages.includes(feature)||![useIt,pay].every(v=>['Yes','Maybe','No','Skip'].includes(v))||!str(message,1500)||!str(name,80)||!str(email,254)||typeof beta!=='boolean'||typeof consent!=='boolean'||(kind==='Beta'&&!beta)||((beta||email||name||consent)&&(!consent||!/^\S+@\S+\.\S+$/.test(email)))||(!beta&&!message.trim()&&!rating&&!ease))return send(400,{})
  if(Date.now()-req.session.lastFeedback<1500)return res.sendStatus(429)
  req.session.lastFeedback=Date.now()
  const [result]=await pool.execute('INSERT INTO qa_feedback (created,kind,persona,rating,ease,feature,useIt,pay,message,beta,name,email) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',[Date.now(),kind,persona,rating,ease,feature,useIt,pay,message,+beta,consent?name:null,consent?email:null])
  res.status(201).json({id:result.insertId})
 }))
 app.post('/state',local,requireAdmin,run(async(req,res)=>{
  const {state,id}=req.body
  if(!states.includes(state)||!num(id))return res.sendStatus(400)
  const [result]=await pool.execute('UPDATE qa_feedback SET state=? WHERE id=?',[state,id])
  res.json({ok:result.affectedRows===1})
 }))
 app.post('/report',local,requireAdmin,run(async(req,res)=>{
  const [visits]=await pool.query('SELECT * FROM qa_visits ORDER BY started,id')
  const [feedback]=await pool.query('SELECT * FROM qa_feedback ORDER BY id DESC')
  res.set('Cache-Control','no-store').json({visits,feedback,states})
 }))
}
