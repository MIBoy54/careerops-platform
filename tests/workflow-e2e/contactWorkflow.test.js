
import {test,expect} from '@playwright/test';
import {login} from '../helpers/auth.js';
async function find(page,id){
 await page.locator('#exploreMenu summary').click();
 await page.locator('[data-target="contactFormSection"]').click();
 await page.locator('#company').fill('WF');
 await page.locator('[data-contact-id="'+id+'"]').click();
}
test('owner creates independent workflow fields, edits stages and filters Hired accurately',async({page})=>{
 await page.route("**/api/auth/me", async route => {
  const response=await route.fetch();
  const data=await response.json();
  await route.fulfill({response,json:{...data,app_env:"production"}});
 });
 await login(page);let id;
 try{
  await page.locator('#exploreMenu summary').click();
  await page.locator('[data-target="contactFormSection"]').click();
  expect(await page.locator('#role_category option').evaluateAll(options=>options.map(o=>o.value).filter(Boolean))).toEqual(['Consultant','Individual Contributor','Leadership']);
  expect(await page.locator('#hiring_stage option').evaluateAll(options=>options.map(o=>o.value).filter(Boolean))).toEqual(["Applied","Submitted","AI / Automated Screening","Recruiter Interview","HR Interview","Technical Assessment","1st Interview","2nd Interview","3rd Interview","Final Interview","Offer Letter"]);
  expect(await page.locator('#position_status option').evaluateAll(options=>options.map(o=>o.value).filter(Boolean))).toEqual(['Accepted','Awaiting Decision','Closed','Ghosted','Hired','On-hold','Position Filled','Position Canceled','Withdrawn','Offer Received','Offer Declined','Offer Rescinded','Offer Accepted','Rejected']);
  await expect(page.getByLabel('Entered By')).toHaveValue('Bruce');
  await page.getByLabel('Entered By').selectOption('Gabe');
  const company='WF canonical '+Date.now();
  await page.locator('#recruiter_name').fill('Workflow fixture');
  await page.locator('#company').fill(company);
  await page.locator('#role_level').fill('Quality Lead');
  await page.locator('#role_category').selectOption('Individual Contributor');
  await expect(page.locator('#interview_date')).toBeHidden();
  await page.locator('#date_contacted').fill('2026-11-01');
  for(const stage of ['AI / Automated Screening','Technical Assessment']){
    await page.locator('#hiring_stage').selectOption(stage);
    await expect(page.locator('#interview_date')).toBeHidden();
  }
  await page.locator('#hiring_stage').selectOption('Recruiter Interview');
  await expect(page.locator('#interview_date')).toBeVisible();
  await page.locator('#position_status').selectOption('Awaiting Decision');
  const created=page.waitForResponse(r=>r.url().endsWith('/api/contacts')&&r.request().method()==='POST');
  await page.locator('#contactForm button[type="submit"]').click();const response=await created;
  expect(response.status()).toBe(201);id=(await response.json()).id;
  await expect(page.locator('#company')).toHaveValue('');
  await find(page,id);
  await expect(page.getByLabel('Entered By')).toHaveValue('Gabe');
  await page.getByLabel('Entered By').selectOption('Bruce');
  await expect(page.locator('#hiring_stage')).toHaveValue('Recruiter Interview');
  await page.locator('#hiring_stage').selectOption('Submitted');await page.locator('#position_status').selectOption('On-hold');
  let saved=page.waitForResponse(r=>r.url().endsWith('/api/contacts/'+id)&&r.request().method()==='PUT');
  await page.locator('#contactForm button[type="submit"]').click();expect((await saved).status()).toBe(200);
  await expect(page.locator('#company')).toHaveValue('');await find(page,id);
  await expect(page.getByLabel('Entered By')).toHaveValue('Bruce');
  await expect(page.locator('#hiring_stage')).toHaveValue('Submitted');await expect(page.locator('#position_status')).toHaveValue('On-hold');
  await page.locator('#hiring_stage').selectOption('1st Interview');await page.locator('#position_status').selectOption('Hired');
  saved=page.waitForResponse(r=>r.url().endsWith('/api/contacts/'+id)&&r.request().method()==='PUT');
  await page.locator('#contactForm button[type="submit"]').click();expect((await saved).status()).toBe(200);
  await expect(page.locator('#company')).toHaveValue('');
  const record=(await(await page.request.get('/api/contacts')).json()).find(row=>row.id===id);
  expect(record).toMatchObject({hiring_stage:'1st Interview',position_status:'Hired',role_category:'Individual Contributor',status:'Interviewing',reported_unemployment:'No'});
  await page.locator('#exploreMenu summary').click();
  await page.locator('[data-target="savedContactsSection"]').click();await page.locator('#positionFilter').selectOption('Hired');
  await expect(page.locator('#contactsTable')).toContainText(company);
  await page.locator('#positionFilter').selectOption('Awaiting Decision');await expect(page.locator('#contactsTable')).not.toContainText(company);
  await page.locator('#exploreMenu summary').click();
  await page.locator('[data-target="dashboardSection"]').click();
  await expect(page.locator('#careerDash')).toContainText('Hired');
  await expect(page.locator('#dashboardContactTotals')).toHaveCount(0);
  await expect(page.locator('#stageFilter option[value="Hiring Interview"]')).toHaveCount(0);
  await page.locator('#careerDash .dashBar').filter({hasText:'1st Interview'}).click();
  const results=page.getByRole('dialog',{name:'1st Interview results'});
  await results.getByRole('combobox',{name:'Position status for '+company}).selectOption('Accepted');
  await expect(results.getByRole('status')).toHaveText('Position status saved.');
  const updated=(await(await page.request.get('/api/contacts')).json()).find(row=>row.id===id);
  expect(updated).toMatchObject({hiring_stage:'1st Interview',position_status:'Accepted',company,status:'Interviewing'});
  await results.getByRole('button',{name:'Edit Contact for '+company}).click();
  await expect(page.locator('#company')).toHaveValue(company);
  await expect(page.locator('#date_contacted')).toHaveValue('2026-11-01');
  await page.locator('#interview_date').fill('2026-11-05');
  await page.locator('#contactForm button[type="submit"]').click();
  await expect(results.getByRole('row').filter({hasText:company})).toContainText('2026-11-05');
 }finally{if(id)await page.request.delete('/api/contacts/'+id);}
});
test('editing ambiguous legacy data does not guess or discard its classifications',async({page})=>{
 await login(page);let id;
 try{
  const response=await page.request.post('/api/contacts',{data:{company:'WF legacy '+Date.now(),recruiter_name:'Legacy fixture',role_level:'Director',role_type:'QE Transformation',status:'Offer',reported_unemployment:'Yes'}});
  id=(await response.json()).id;
  await page.reload();await expect(page.locator('html')).toHaveAttribute('data-careerops-ready','true');
  await find(page,id);
  for(const field of ['role_category','hiring_stage','position_status','entered_by'])await expect(page.locator('#'+field)).toHaveValue('');
  await expect(page.locator('#legacyWorkflowContext')).toContainText('QE Transformation');
  await expect(page.locator('#legacyWorkflowContext')).toContainText('Offer');
  await page.locator('#notes').fill('Edited fixture note');
  const saved=page.waitForResponse(r=>r.url().endsWith('/api/contacts/'+id)&&r.request().method()==='PUT');
  await page.locator('#contactForm button[type="submit"]').click();expect((await saved).status()).toBe(200);
  const record=(await(await page.request.get('/api/contacts')).json()).find(row=>row.id===id);
  expect(record).toMatchObject({role_type:'QE Transformation',status:'Offer',role_category:null,hiring_stage:null,position_status:null,reported_unemployment:'Yes'});
 }finally{if(id)await page.request.delete('/api/contacts/'+id);}
});
test('guest can view canonical fields but cannot change or save them',async({page})=>{
 const contact={id:99,company:'WF protected fixture',recruiter_name:'Protected contact',role_level:'Lead',role_category:'Leadership',hiring_stage:'HR Interview',interview_date:'2026-11-05',position_status:'Rejected',role_type:'QE Transformation',status:'Interviewing'};
 await page.route('**/api/auth/me',route=>route.fulfill({json:{app_env:'demo',user:{role:'guest'}}}));
 await page.route('**/api/contacts',route=>route.fulfill({json:[contact]}));
 await page.goto('/');await expect(page.locator('html')).toHaveAttribute('data-careerops-ready','true');await expect(page.locator('#dashboardKpiInterviews')).toHaveText('1');
 await expect(page.locator('#dashboardKpiInterviewRate')).toHaveText('100.0%');
 await expect(page.locator('#dashboardOpenInterviews')).toHaveText('0');
 await page.locator('#exploreMenu summary').click();
 await page.locator('[data-target="dashboardSection"]').click();
 await page.locator('#careerDash .dashBar').filter({hasText:'HR Interview'}).click();
 const results=page.getByRole('dialog',{name:'HR Interview results'});
 await expect(results.locator('tbody td')).toHaveText(['Rejected','2026-11-05','WF protected fixture']);
 await expect(results.locator('select')).toHaveCount(0);
 await expect(results.getByRole('button',{name:/Edit Contact/})).toHaveCount(0);
 await results.getByRole('button',{name:'Close'}).click();
 await find(page,99);
 for(const [field,value] of [['role_category','Leadership'],['hiring_stage','HR Interview'],['position_status','Rejected']]){
  await expect(page.locator('#'+field)).toHaveValue(value);await expect(page.locator('#'+field)).toBeDisabled();
 }
 await expect(page.locator('#contactForm button[type="submit"]')).toBeDisabled();
});
test('follow-up queue opens a contact and records a response without sending outreach',async({page})=>{
 const contact={id:313,company:'Synthetic Health',role_level:'Quality Lead',recruiter_name:'Test',hiring_stage:'2nd Interview',position_status:'Awaiting Decision',entered_by:'Dot',workflow_version:2,follow_up_status:{state:'Due today',due:'2026-12-17'}};
 await page.route('**/api/auth/me',async route=>{
 const response=await route.fetch();
 await route.fulfill({response,json:{...await response.json(),follow_up_enabled:true}});
 });
 await page.route('**/api/contacts',route=>route.fulfill({json:[contact]}));
 await login(page);
 await page.locator('#exploreMenu summary').click();
 await page.locator('[data-target="dashboardSection"]').click();
 await expect(page.locator('#dashboardSection time[datetime="2026-02-10"]')).toHaveText('10 Feb 2026');
 await expect(page.locator('#dashUpdated')).toContainText('Last updated');
 await page.locator('#careerDash .dashMetric').first().click();
 await expect(page.locator('#dashRecords')).toContainText('Synthetic Health');
 await page.locator('#dashRecords .dashClose').click();
 await page.locator('.dashTabs').getByText('Reporting').click();
 await expect(page.locator('#careerDash')).toContainText('Reported share');
 await page.locator('.dashTabs').getByText('Pipeline').click();
 await expect(page.locator('#dashboardSection')).not.toContainText('All Contact Records');
 const chart=page.locator('#careerDash article').filter({hasText:'Last recorded stage'});
 await expect(chart.locator('.dashBar span')).toHaveText(["Applied","Submitted","AI / Automated Screening","Recruiter Interview","HR Interview","Technical Assessment","1st Interview","2nd Interview","3rd Interview","Hiring Interview","Offer Letter"]);
 await expect(chart.locator('.dashBar b')).toHaveText(["0","0","0","0","0","0","0","1","0","0","0"]);
 for(const stage of ['AI / Automated Screening','Technical Assessment']){
   await chart.locator('.dashBar').filter({hasText:stage}).click();
   await expect(page.locator('#interviewResultsTitle')).toHaveText(stage+' results');
   await page.locator('#interviewResults form button').click();
 }
 await chart.locator('.dashBar').filter({hasText:'2nd Interview'}).click();
 await expect(page.locator('#interviewResults')).toContainText('Synthetic Health');
 await page.locator('#resultsCompanyHeader button').click();
 await page.locator('#interviewResults form button').click();
 await chart.locator('.dashBar').filter({hasText:'Hiring Interview'}).click();
 await expect(page.locator('#interviewResultsTitle')).toHaveText('Hiring Interview results');
 await page.locator('#interviewResults form button').click();
 await page.locator('.dashTabs').getByText('Today').click();
 await page.locator('#followQueue summary').first().click();
 await page.locator('#followQueue button').click();
 await expect(page.locator('#planSummary')).toContainText('Due today');
 await expect(page.locator('#role_title')).toHaveValue('Quality Lead');
 await page.locator('#role_level').fill('QA Manager');
 await expect(page.locator('#role_title')).toHaveValue('QA Manager');
 await page.locator('#role_title').fill('Director of QA');
 await page.locator('#role_level').fill('Director');
 await expect(page.locator('#role_title')).toHaveValue('Director of QA');
 await expect(page.locator('#computedDue')).toHaveValue('2026-12-17');
 await expect(page.locator('.focus-fields')).toHaveCount(1);
 await expect(page.locator('#workflow_version')).toHaveValue('2');
 await page.locator('#position_status').selectOption('Ghosted');
 await page.locator('#last_response_date').fill('2026-12-17');
 await expect(page.locator('#position_status')).toHaveValue('Awaiting Decision');
 await page.getByRole('button',{name:'Expand all',exact:true}).click();
 await expect(page.locator('#entered_by')).toHaveValue('Dot');
});
