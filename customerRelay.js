import {createHmac} from 'node:crypto'
const relay=token=>createHmac('sha256',token).update('careerops-demowrite-v1').digest('hex')
import {fileURLToPath} from 'node:url'
export function mountCustomerRelay(app,config){
 const auth=relay(config.token)
 let balance=120,updated=Date.now()
 for(const f of ['track.js','feedback.js','style.css','careerops.png','favicon.svg','feedback.html']){
  app.get('/insights/'+f,(req,res)=>res.sendFile(fileURLToPath(new URL('./insights/'+f,import.meta.url))))
 }
 for(const name of ['feedback','visit'])app.post('/insights/'+name,async(req,res)=>{
  if(req.get('origin')!=='https://'+req.get('host')||!req.is('application/json'))return res.sendStatus(403)
  const body=JSON.stringify(req.body)
  if(Buffer.byteLength(body)>8192)return res.sendStatus(413)
  const now=Date.now()
  balance=Math.min(120,balance+(now-updated)/100)
  updated=now
  if(balance<1||(name==='feedback'&&now-req.session.lastFeedback<2000))return res.sendStatus(429)
  balance--
  if(name==='feedback')req.session.lastFeedback=now
  try{
   const upstream=await fetch(new URL('/internal/customer/'+name,config.url),{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json','X-Insights-Relay':auth},body})
   if(!upstream.ok)return res.sendStatus([400,429].includes(upstream.status)?upstream.status:503)
   const result=await upstream.json()
   res.status(upstream.status).json(name==='visit'?{ok:true}:{id:result.id})
  }catch{res.sendStatus(503)}
 })
}
