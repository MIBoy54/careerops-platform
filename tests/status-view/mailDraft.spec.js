import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
test('missing mail data is red, focused and blocked while edits survive closing and reopening',async({page})=>{
 let outbound=0;
 await page.route('http://careerops.test/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/auth/me')return route.fulfill({json:{app_env:'production',follow_up_enabled:true,user:{id:1,role:'admin'}}});
  if(path==='/api/contacts'||path==='/api/reports')return route.fulfill({json:[]});
  if(path.startsWith('/api/mail/')){outbound++;return route.fulfill({status:409,json:{error:'Not configured'}});}
  if(path.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Optional fixture unavailable'}});
  const file=path==='/'?'ui/index.html':path.slice(1);try{return route.fulfill({body:await readFile(resolve(file)),contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'});}catch{return route.fulfill({status:404,body:''});}
 });
 await page.goto('http://careerops.test/');await expect(page.locator('html')).toHaveAttribute('data-careerops-ready','true');
 await page.locator('#exploreMenu summary').click();await page.getByRole('button',{name:'Employer Contact Form',exact:true}).click();
 await page.locator('.mail-draft > summary').click();await page.getByRole('button',{name:'Review & Send',exact:true}).click();
 await expect(page.locator('#company')).toBeFocused();await expect(page.getByLabel('Recipient email',{exact:true})).toHaveAttribute('aria-invalid','true');
 expect(await page.getByLabel('Recipient email',{exact:true}).evaluate(el=>getComputedStyle(el).borderTopColor)).toBe('rgb(185, 28, 28)');
 expect(outbound).toBe(0);await expect(page.getByRole('dialog',{name:'Review email before sending'})).not.toBeVisible();
 await page.getByLabel('Draft message',{exact:true}).fill('My edited message that must survive validation.');
 await page.locator('.mail-draft > summary').click();await page.locator('.mail-draft > summary').click();
 await expect(page.getByLabel('Draft message',{exact:true})).toHaveValue('My edited message that must survive validation.');
 await page.getByRole('button',{name:'Review & Send',exact:true}).click();expect(outbound).toBe(0);
 await expect(page.getByLabel('Recipient email',{exact:true})).toHaveAttribute('aria-invalid','true');
});

for(const provider of ['outlook','gmail'])test(provider+' sends only after exact-message approval',async({page})=>{
 let reviews=0,sends=0;
 if(provider==='gmail')await page.addInitScript(()=>{window.google={accounts:{oauth2:{
  hasGrantedAllScopes:(response,...scopes)=>scopes.every(scope=>response.scope.split(' ').includes(scope)),
  initTokenClient:options=>({requestAccessToken:()=>options.callback({access_token:'synthetic-test-token',scope:'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.send'})})
 }}};});
 await page.route('http://careerops.test/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/src/mailAuth.js'&&provider==='outlook')return route.fulfill({contentType:'text/javascript',body:"export async function connectMailbox(provider){return {provider,email:'owner@example.com',token:'synthetic-test-token'};}"});
  if(path==='/api/auth/me')return route.fulfill({json:{app_env:'production',follow_up_enabled:true,user:{id:1,role:'admin'}}});
  if(path==='/api/contacts'||path==='/api/reports')return route.fulfill({json:[]});
  if(path==='/api/mail/config')return route.fulfill({json:{enabled:true,clients:{gmail:'synthetic-public-client'}}});
  if(path==='/api/mail/identity')return route.fulfill({json:{email:'owner@example.com'}});
  if(path==='/api/mail/review'){reviews++;expect(route.request().postDataJSON().to).toBe('recruiter@example.com');return route.fulfill({json:{reviewId:'synthetic-review',state:'ready'}});}
  if(path==='/api/mail/send'){sends++;expect(route.request().postDataJSON().approved).toBe(true);return route.fulfill({json:{state:'submitted',message:'Submitted. Delivery is not confirmed.'}});}
  if(path.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Optional fixture unavailable'}});
  const file=path==='/'?'ui/index.html':path.slice(1);try{return route.fulfill({body:await readFile(resolve(file)),contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'});}catch{return route.fulfill({status:404,body:''});}
 });
 await page.goto('http://careerops.test/');await expect(page.locator('html')).toHaveAttribute('data-careerops-ready','true');
 await page.locator('#exploreMenu summary').click();await page.getByRole('button',{name:'Employer Contact Form',exact:true}).click();
 await page.locator('#company').fill('Synthetic Company');await page.locator('[name="role_title"]').fill('QA Lead');
 await page.locator('.mail-draft > summary').click();await page.getByLabel('Send using',{exact:true}).selectOption(provider);
 await page.getByLabel('Recipient email',{exact:true}).fill('recruiter@example.com');
 await page.getByLabel('I verified this is the intended recruiter or employer address').check();
 await page.getByRole('button',{name:'Connect selected mailbox'}).click();
 await expect(page.locator('.mail-draft [data-status]')).toContainText('Connected: owner@example.com');
 await expect(page.getByLabel('Recipient email',{exact:true})).toHaveValue('recruiter@example.com');
 await expect(page.getByLabel('I verified this is the intended recruiter or employer address')).toBeChecked();
 await page.getByRole('button',{name:'Review & Send',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Review email before sending'});await expect(dialog).toBeVisible();
 await expect(dialog).toContainText('From: owner@example.com');await expect(dialog).toContainText('To: recruiter@example.com');expect(reviews).toBe(1);expect(sends).toBe(0);
 await page.getByRole('button',{name:'Approve & Send',exact:true}).click();await expect(dialog).not.toBeVisible();
 await expect(page.locator('.mail-draft [data-status]')).toContainText('Delivery is not confirmed');expect(sends).toBe(1);
});
