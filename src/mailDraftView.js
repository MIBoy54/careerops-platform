import {validateMail} from './mailValidation.js';
import {connectMailbox} from './mailAuth.js';
export function createMailDraft(form){
 const root=document.createElement('details');root.className='mail-draft';
 root.innerHTML=`<summary>Review a draft · no email sent</summary>
 <div class="grid">
 <label>Message type<select data-field="kind"><option>Follow-up</option><option>Interview thank-you</option></select></label>
 <label>Send using<select data-field="provider" aria-label="Send using"><option value="outlook">Outlook</option><option value="gmail">Gmail</option></select></label>
 <label>Recipient email<input data-field="to" type="text" aria-label="Recipient email" aria-required="true"></label>
 <label class="mail-verify"><input data-field="recipientVerified" type="checkbox">I verified this is the intended recruiter or employer address</label>
 <label>Subject<input data-field="subject" type="text" aria-label="Email subject" aria-required="true"></label>
 <label class="mail-body">Message<textarea data-field="message" rows="8" aria-label="Draft message" aria-required="true"></textarea></label>
 <label><input data-field="attachmentRequired" type="checkbox">Attachment required</label>
 <label>Attachments (maximum 2 MB total)<input data-field="attachments" type="file" multiple aria-label="Mail attachments"></label>
 </div><p data-status role="status">Draft only. Connect a mailbox, review the exact message, then approve that one send.</p>
 <button type="button" data-connect>Connect selected mailbox</button>
 <button type="button" data-review>Review &amp; Send</button>
 <dialog aria-label="Review email before sending"><h2>Review email before sending</h2><pre data-preview></pre><p>Attachments listed here will be included. Submission does not confirm recipient delivery.</p><button type="button" data-back>Back to editing</button><button type="button" data-send>Approve &amp; Send</button></dialog>`;
 const field=k=>root.querySelector('[data-field="'+k+'"]');
 const dialog=root.querySelector('dialog'),status=root.querySelector('[data-status]');
 let dirty=false,connection=null,review=null,busy=false,contact='',validated=false,kindIndex=0,revision=0;
 const value=()=>({provider:field('provider').value,to:field('to').value.trim(),recipientVerified:field('recipientVerified').checked,subject:field('subject').value,message:field('message').value,company:form.elements.company.value,role:form.elements.role_title.value,attachmentRequired:field('attachmentRequired').checked,attachments:[...field('attachments').files].map(f=>({name:f.name,size:f.size}))});
 function clearErrors(){form.querySelectorAll('.mail-error').forEach(e=>e.remove());[...root.querySelectorAll('[aria-invalid]'),...form.querySelectorAll('[data-mail-invalid]')].forEach(e=>{e.removeAttribute('aria-invalid');e.removeAttribute('aria-describedby');e.removeAttribute('data-mail-invalid')});}
 function showErrors(errors,focus=true){clearErrors();let first;
  for(const [key,message] of Object.entries(errors)){
   const el=field(key)||(key==='company'?form.elements.company:key==='role'?form.elements.role_title:null);if(!el)continue;
   const text=document.createElement('small');text.className='mail-error';text.id='mail-error-'+key;text.textContent=message;
   el.setAttribute('aria-invalid','true');el.setAttribute('aria-describedby',text.id);el.setAttribute('data-mail-invalid','true');el.closest('label')?.append(text);
   if(!text.isConnected)el.after(text);el.closest('details')?.setAttribute('open','');first ||= el;
  }
  if(focus)first?.focus();return first;
 }
 function generate(){
  const key=[form.elements.company.value,form.elements.role_title.value,form.elements.recruiter_name.value].join('|');
  if(key!==contact){dirty=false;contact=key;field('recipientVerified').checked=false;field('attachments').value='';}
  if(dirty)return;
  const who=form.elements.recruiter_name.value.trim()||'there',role=form.elements.role_title.value.trim()||'the opportunity',company=form.elements.company.value.trim();
  field('to').value=form.elements.email.value||'';
  field('subject').value=(field('kind').selectedIndex?'Thank you — ':'Following up — ')+role+(company?' at '+company:'');
  field('message').value='Hi '+who+',\n\n'+(field('kind').selectedIndex?'Thank you for taking the time to discuss '+role+' at '+company+'. I appreciated learning about the team and would welcome the chance to continue the conversation.':'I’m following up on '+role+' at '+company+'. Is there an update on timing or next steps?')+'\n\nBest,\nBruce';
 }
 // Initialize before the summary's default toggle so delayed toggle events cannot erase typed fields.
 root.querySelector('summary').addEventListener('click',()=>{if(!root.open)generate();});
 root.ontoggle=()=>{if(root.open)generate()};
 root.addEventListener('input',()=>{revision++;dirty=true;review=null;if(validated)showErrors(validateMail(value()),false);});
 field('kind').onchange=()=>{if(dirty && !confirm('Replace the current edited draft with a new message template?')){field('kind').selectedIndex=kindIndex;return;}kindIndex=field('kind').selectedIndex;dirty=false;generate();};
 field('provider').onchange=()=>{connection=null;review=null;status.textContent='Connect the selected mailbox before sending.';};
 field('to').addEventListener('input',()=>field('recipientVerified').checked=false);
 form.addEventListener('reset',()=>{revision++;root.open=false;dirty=false;contact='';review=null;validated=false;kindIndex=0;clearErrors();field('message').value='';field('to').value='';field('subject').value='';field('attachments').value='';field('recipientVerified').checked=false;status.textContent='Draft only. No email sent.';if(dialog.open)dialog.close();});
 const connect=root.querySelector('[data-connect]');
 connect.onclick=async()=>{connect.disabled=true;try{const mailbox=await connectMailbox(field('provider').value);if(mailbox.provider!==field('provider').value)throw Error('Mailbox selection changed. Connect again.');connection=mailbox;revision++;review=null;status.textContent='Connected: '+connection.email+'. No email sent.';}catch(e){status.textContent=e.message;}finally{connect.disabled=false;}};
 root.querySelector('[data-review]').onclick=async()=>{
  if(busy)return;validated=true;const data=value(),errors=validateMail(data);if(showErrors(errors)){status.textContent='Correct the highlighted fields. No email sent.';return;}
  if(!connection || connection.provider!==data.provider){showErrors({provider:'Connect the selected mailbox before sending.'});status.textContent='Connect the selected mailbox first. No email sent.';connect.focus();return;}
  const mailbox=connection,reviewRevision=revision;busy=true;try{
   const attachments=await Promise.all([...field('attachments').files].map(f=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve({name:f.name,size:f.size,type:f.type,content:r.result.split(',')[1]});r.onerror=reject;r.readAsDataURL(f);}))); 
   const res=await fetch('/api/mail/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,attachments,sender:mailbox.email})});const result=await res.json();
   if(!res.ok){if(result.errors)showErrors(result.errors);throw Error(result.error||'Review unavailable. No email sent.');}
   if(reviewRevision!==revision)throw Error('The draft changed. Review it again. No email sent.');
   review={...result,mailbox};root.querySelector('[data-preview]').textContent='From: '+mailbox.email+'\nTo: '+data.to+'\nSubject: '+data.subject+'\nAttachments: '+(attachments.map(a=>a.name).join(', ')||'None')+'\n\n'+data.message;
   root.querySelector('[data-send]').disabled=false;dialog.showModal();status.textContent='Reviewed draft ready for your approval. No email sent.';
  }catch(e){status.textContent=e.message||'Could not prepare the review. No email sent.';}finally{busy=false;}
 };
 root.querySelector('[data-back]').onclick=()=>{dialog.close();review=null;};
 root.querySelector('[data-send]').onclick=async()=>{
  if(busy||!review)return;busy=true;root.querySelector('[data-send]').disabled=true;
  try{
   const res=await fetch('/api/mail/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reviewId:review.reviewId,provider:review.mailbox.provider,token:review.mailbox.token,approved:true})});
   const result=await res.json();status.textContent=result.message||result.error||'Send status unknown. Check Sent Items before doing anything else.';root.querySelector('summary').textContent=result.state==='submitted'?'Review a draft · submitted to mailbox':result.state==='unknown'?'Review a draft · send status unknown':'Review a draft · no email sent';if(result.state==='unknown')field('recipientVerified').checked=false;review=null;
  }catch{status.textContent='Send status unknown. Check Sent Items before retrying. The draft is preserved.';root.querySelector('summary').textContent='Review a draft · send status unknown';field('recipientVerified').checked=false;review=null;}
  finally{busy=false;dialog.close();}
 };
 return root;
}
