import {expect,it,vi,afterEach} from 'vitest';
import express from 'express';
import {mountNetwork,normalize,publicPerson} from '../../network.js';
import {once} from 'node:events';
const servers=[];
afterEach(()=>{for(const s of servers.splice(0))s.close();vi.restoreAllMocks()});
const record={name:'A',role:'Lead',company:'Lab',linkedin:'https://www.linkedin.com/in/sample',email:'private',notes:'secret',visible:true};
async function start(opts){
 const app=express();
 app.use(express.json());
 app.use((req,res,next)=>{req.session={user:{role:req.get('x-role')}};next()});
 mountNetwork(app,{requireAuth:(req,res,next)=>next(),...opts});
 const server=app.listen(0,'127.0.0.1');
 servers.push(server);
 await once(server,'listening');
 return 'http://127.0.0.1:'+server.address().port;
}
it('keeps publication explicit and removes visibility on archive',()=>{
 expect(normalize({name:'Name'}).visible).toBe(false);
 expect(normalize({...record,archived:true}).visible).toBe(false);
 expect(normalize({...record,linkedin:'https://linkedin.com.evil.example/in/person'})).toBeNull();
 expect(Object.keys(publicPerson(record))).toEqual(['name','company','role','linkedin']);
});
it('requires admin for private access and protects the published feed',async()=>{
 const pool={query:vi.fn(async()=>[[record]])};
 const base=await start({pool,production:true,config:{token:'test'}});
 const api=base+'/api/network/talent';
 expect((await fetch(api)).status).toBe(403);
 expect((await fetch(api,{method:'POST'})).status).toBe(403);
 expect((await fetch(base+'/internal/network/talent')).status).toBe(403);
 expect(pool.query).not.toHaveBeenCalled();
 const feed=await fetch(base+'/internal/network/talent',{headers:{authorization:'Bearer test'}});
 expect(await feed.json()).toEqual([publicPerson(record)]);
 expect(pool.query.mock.calls[0][0]).toContain('visible=1 AND archived=0');
 expect((await (await fetch(api,{headers:{'x-role':'admin'}})).json()).editable).toBe(true);
});
it('blocks demo writes and strips private data even if upstream returns it',async()=>{
 const base=await start({demo:true,config:{url:'https://example.org',token:'test'}});
 const request=globalThis.fetch;
 vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json([record]));
 const url=base+'/api/network/recruiters';
 expect((await request(url,{method:'POST'})).status).toBe(403);
 expect(await (await request(url)).json()).toEqual({editable:false,people:[publicPerson(record)]});
});