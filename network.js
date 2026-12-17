import {requireAdmin} from './src/adminAccess.js';
import {timingSafeEqual} from 'node:crypto';

const groups = ['recruiters','talent'];
const fields = {name:150,company:180,role:180,linkedin:400,email:254,phone:50,focus:500,status:120,date:10,notes:3000,source:250};
export function profile(value) {
  return typeof value==='string' && /^https:\/\/(?:www\.)?linkedin\.com\/in\/[\w-]+\/?$/i.test(value) ? value : '';
}
export function publicPerson(p) {
  return {name:p.name,company:p.company,role:p.role,linkedin:profile(p.linkedin)};
}
export function normalize(body) {
  const p={};
  for (const [key,max] of Object.entries(fields)) {
    const v=body[key]??'';
    if(typeof v!=='string'||v.length>max) return null;
    p[key]=v.trim();
  }
  if(!p.name || (p.linkedin&&!profile(p.linkedin))) return null;
  if(p.date && (!/^\d{4}-\d\d-\d\d$/.test(p.date)||!Number.isFinite(Date.parse(p.date))||new Date(p.date).toISOString().slice(0,10)!==p.date)) return null;
  p.archived=body.archived===true;
  p.visible=!p.archived && body.visible===true;
  return p;
}
export function mountNetwork(app,{pool,production,demo,config,requireAuth}) {
  const route='/api/network/:group';
  const internal='/internal/network/:group';
  function guard(req,res,next){
    res.set('Cache-Control','private, no-store');
    if(!groups.includes(req.params.group)) return res.sendStatus(404);
    next();
  }
  function handle(fn){
    return async(req,res)=>{
      try {await fn(req,res)}
      catch(err){
        if(err.code==='ER_DUP_ENTRY') return res.status(409).json({error:'Name already listed. Check archived entries too.'});
        console.error('Directory request failed',err.code||err.name);
        res.status(503).json({error:'Directory temporarily unavailable.'});
      }
    };
  }
  if(production && config) app.get(internal,guard,handle(async(req,res)=>{
    const expected=Buffer.from('Bearer '+config.token);
    const got=Buffer.from(req.get('authorization')||'');
    if(got.length!==expected.length||!timingSafeEqual(got,expected)) return res.sendStatus(403);
    const [rows]=await pool.query('SELECT name,company,role,linkedin FROM network_people WHERE directory=? AND visible=1 AND archived=0 ORDER BY name',[req.params.group]);
    res.json(rows.map(publicPerson));
  }));
  if(demo){
    app.get(route,guard,requireAuth,handle(async(req,res)=>{
      if(!config) return res.sendStatus(503);
      const response=await fetch(new URL('/internal/network/'+req.params.group,config.url),{
        headers:{Authorization:'Bearer '+config.token},redirect:'error',signal:AbortSignal.timeout(8000)
      });
      if(!response.ok) return res.sendStatus(503);
      res.json({people:(await response.json()).map(publicPerson),editable:false});
    }));
    app.all(route,guard,(_req,res)=>res.sendStatus(403));
    return;
  }
  if(!production) return;
  app.get(route,guard,requireAdmin,handle(async(req,res)=>{
    const [people]=await pool.query('SELECT * FROM network_people WHERE directory=? ORDER BY archived,name',[req.params.group]);
    res.json({people:people.map(p=>({...p,visible:!!p.visible,archived:!!p.archived})),editable:true});
  }));
  app.post(route,guard,requireAdmin,handle(async(req,res)=>{
    if(!req.is('application/json')||!req.body) return res.sendStatus(400);
    const p=normalize(req.body);
    if(!p) return res.status(400).json({error:'Check field lengths, date and LinkedIn profile URL.'});
    const group=req.params.group;
    if(req.body.id==null){
      await pool.query('INSERT INTO network_people SET ?', {...p,directory:group});
    }else{
      const [result]=await pool.query('UPDATE network_people SET ?, revision=revision+1 WHERE directory=? AND id=? AND revision=?',[p,group,Number(req.body.id),Number(req.body.revision)]);
      if(!result.affectedRows) return res.status(409).json({error:'Record changed. Reopen the directory to refresh.'});
    }
    res.sendStatus(204);
  }));
}
