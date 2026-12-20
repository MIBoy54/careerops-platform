// Isolated UI test. Every request is intercepted. No live API or database access.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const browser=await chromium.launch()
try{
 for(const role of ['admin','guest']){
  const p=await browser.newPage()
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(2500)
  await p.route('**/*',async route=>{
   const u=new URL(route.request().url())
   if(u.origin!=='http://127.0.0.1:4199')return route.abort()
   const path=u.pathname
   if(path==='/')return route.fulfill({contentType:'text/html',body:readFileSync('ui/index.html')})
   if(/^\/src\/[\w/.-]+\.(js|css)$/.test(path))return route.fulfill({path:path.slice(1)})
   if(path.startsWith('/api/network/'))return route.fulfill({json:{people:[],editable:role==='admin'}})
   if(path==='/api/auth/me')return route.fulfill({json:{user:{role,full_name:'DEV Sample'},app_env:'dev'}})
   return route.fulfill({json:path==='/api/analytics/start'?{session_id:1}:[]})
  })
  await p.goto('http://127.0.0.1:4199/')
  await p.waitForLoadState('networkidle')
  console.log(role,'startup errors',errors)
  assert.equal(await p.getByText('Customer Insights',{exact:true}).count(),role==='admin'?1:0)
  for(const button of await p.locator('button[data-target]').all()){
   const target=await button.getAttribute('data-target')
   if(await p.locator('#exploreMenu:not([open])').count())await p.locator('#exploreMenu summary').click()
   if(!await button.isVisible()){console.log(role,target,'hidden');continue}
   await button.click()
   await p.locator('#'+target+'.active-section').waitFor()
   console.log(role,target,'opened')
  }
  assert.equal(await p.locator('#contactForm button[type=submit]').isDisabled(),role!=='admin')
  assert.deepEqual(errors,[])
  await p.close()
 }
}finally{await browser.close()}