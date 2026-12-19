import express from 'express'
import {fixture} from './fixture.mjs'
import {readFileSync} from 'node:fs'
import {refresh} from '../src/followUpStore.js'
import {captureSnapshot,createGuestSnapshots,snapshotBusinessRead} from '../src/demoSnapshot.js'
import {publicPerson} from '../network.js'
export async function integration(){
 if(process.env.APP_ENV!=='dev')throw Error('Only APP_ENV=dev can run the local integration')
 fixture()
 const {app,devPool}=await import('../src/server.js')
 if(!devPool)throw Error('Expected isolated DEV database')
 const snapshots=createGuestSnapshots({load:()=>captureSnapshot(devPool)})
 if(process.env.INSIGHTS_TEST!=='1'){
  await refresh(devPool)
  setInterval(()=>refresh(devPool).catch(()=>console.error('Local aging failed')),3600000).unref()
 }
 const guest=express()
 guest.disable('x-powered-by')
 guest.use('/guest',async(req,res)=>{
  res.set('Cache-Control','no-store')
  if(req.method!=='GET')return res.sendStatus(403)
  if(req.path==='/api/auth/me')return res.json({user:{id:0,role:'guest',full_name:'DEV guest'},app_env:'demo'})
  const group=req.path.match(/^\/api\/network\/(recruiters|talent)$/)
  try{
   if(group){
    const [rows]=await devPool.execute('SELECT name,company,role,linkedin FROM network_people WHERE directory=? AND visible=1 AND archived=0 ORDER BY name',[group[1]])
    return res.json({editable:false,people:rows.map(publicPerson)})
   }
   if(!/^\/api\/(contacts|reports|companies|demo-refresh)(\/|$)/.test(req.path))return res.sendStatus(403)
   const view=req.get('X-Preview-View')
   req.demoSnapshot=view&&/^[a-f0-9-]{36}$/.test(view)?await snapshots.enter(view):await captureSnapshot(devPool)
   return snapshotBusinessRead(req,res,()=>res.sendStatus(403))
  }catch{return res.sendStatus(503)}
 })
 const shell=readFileSync(new URL('../ui/index.html',import.meta.url),'utf8')
 .replace('<head>','<head><link rel="icon" href="/favicon.svg">')
 .replace('</head>','<link rel="stylesheet" href="/workspace.css"></head>')
 .replace(/<script>.*?<\/script>/g,'')
 .replace(/<script type="module" src="\/src\/app.js[^"]*"><\/script>/,'<script type="module" src="/workbench.js"></script><script type="module" src="/src/app.js"></script>')
 return (req,res,path,auth)=>{
  if(path==='/work'||path==='/explore'){
   if(path==='/work'&&!auth){res.writeHead(302,{Location:'/prod'});res.end();return true}
   res.setHeader('Content-Type','text/html; charset=utf-8')
   res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
   res.end(shell);return true
  }
  if(path.startsWith('/guest/')){guest(req,res);return true}
  if(path.startsWith('/api/')){
   if(!auth||path.startsWith('/api/auth/')&&path!=='/api/auth/me'||(!['GET','HEAD'].includes(req.method)&&req.headers.origin!=='http://'+req.headers.host)){
    res.writeHead(403);res.end();return true
   }
   req.previewAdmin=true
   app(req,res);return true
  }
  if(/^\/src\/[\w-]+\.(js|css)$/.test(path)&&req.method==='GET'){
   const file=new URL('..'+path,import.meta.url)
   res.setHeader('Content-Type',path.endsWith('css')?'text/css':'text/javascript')
   res.end(readFileSync(file));return true
  }
  return false
 }
}