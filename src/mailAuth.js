let config, microsoft;
const grants={outlook:['Mail.Send','User.Read'],gmail:'https://www.googleapis.com/auth/gmail.send openid https://www.googleapis.com/auth/userinfo.email'};
const script = src => new Promise((resolve,reject)=>{
 const el=document.createElement('script');el.src=src;el.onload=resolve;el.onerror=()=>reject(Error('Mailbox sign-in library could not load.'));document.head.append(el);
});
export async function mailboxConfig(){
 if(!config){const r=await fetch('/api/mail/config',{cache:'no-store'});if(!r.ok)throw Error('Mailbox connections are unavailable for this account.');config=await r.json();}
 return config;
}
export async function connectMailbox(provider){
 const c=await mailboxConfig();
 if(!c.enabled || !c.clients[provider])throw Error('This mailbox connection needs CareerOps app registration. No email was sent.');
 let token;
 if(provider==='outlook'){
  if(!window.msal)await script('/mail-vendor/msal-browser.js');
  if(!microsoft){microsoft=new window.msal.PublicClientApplication({auth:{clientId:c.clients.outlook,authority:'https://login.microsoftonline.com/common',redirectUri:location.origin+'/mail-auth.html'},cache:{cacheLocation:'memoryStorage'}});await microsoft.initialize();}
  const result=await microsoft.acquireTokenPopup({scopes:grants.outlook,prompt:'select_account'});token=result.accessToken;
 }else{
  if(!window.google?.accounts?.oauth2)await script('https://accounts.google.com/gsi/client');
  token=await new Promise((resolve,reject)=>{
   const client=window.google.accounts.oauth2.initTokenClient({client_id:c.clients.gmail,scope:grants.gmail,callback:r=>{
    if(r.error){reject(Error('Google did not authorize this mailbox connection. Connect again and review the permission request.'));return;}
    const granted=(...scopes)=>window.google.accounts.oauth2.hasGrantedAllScopes(r,...scopes);
    if(!granted('https://www.googleapis.com/auth/gmail.send')){reject(Error('Gmail send permission was not granted. Connect again and review the send-mail permission.'));return;}
    if(!granted('openid')||!(granted('https://www.googleapis.com/auth/userinfo.email')||granted('email'))){reject(Error('Google account identification permission was not granted. Connect again and review the account permission.'));return;}
    if(typeof r.access_token!=='string'||!r.access_token){reject(Error('Google did not return a mailbox access token. Connect again.'));return;}
    resolve(r.access_token);
   },error_callback:()=>reject(Error('Mailbox connection was canceled or blocked.'))});client.requestAccessToken({prompt:'consent'});
  });
 }
 const r=await fetch('/api/mail/identity',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider,token})});
 if(!r.ok)throw Error('Could not verify the connected mailbox.');
 const identity=await r.json();return {provider,token,email:identity.email};
}
