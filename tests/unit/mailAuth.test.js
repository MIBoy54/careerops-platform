import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
const send='https://www.googleapis.com/auth/gmail.send';
const email='https://www.googleapis.com/auth/userinfo.email';
let request,initialization;
beforeEach(()=>{vi.resetModules();initialization=null;});
afterEach(()=>vi.unstubAllGlobals());
async function connect(response){
 const google={accounts:{oauth2:{
  hasGrantedAllScopes:(r,...scopes)=>scopes.every(s=>String(r.scope||'').split(/\s+/).includes(s)),
  initTokenClient:options=>{initialization=options;return {requestAccessToken:()=>options.callback(response)};}
 }}};
 vi.stubGlobal('window',{google});
 request=vi.fn(async url=>new Response(JSON.stringify(url==='/api/mail/config'?{enabled:true,clients:{gmail:'synthetic-public-client'}}:{email:'owner@example.com'}),{status:200}));
 vi.stubGlobal('fetch',request);
 return (await import('../../src/mailAuth.js')).connectMailbox('gmail');
}
describe('Gmail permission response compatibility',()=>{
 it.each([email,'email'])('accepts a granted email permission represented as %s',async identityScope=>{
  await expect(connect({scope:[send,'openid',identityScope].join(' '),access_token:'synthetic-token'})).resolves.toEqual({provider:'gmail',email:'owner@example.com',token:'synthetic-token'});
  expect(initialization.scope).toBe([send,'openid',email].join(' '));
  expect(request.mock.calls.map(([url])=>url)).toEqual(['/api/mail/config','/api/mail/identity']);
 });
 it('rejects declined send permission even when account identity is granted',async()=>{
  await expect(connect({scope:'openid '+email,access_token:'synthetic-token'})).rejects.toThrow('Gmail send permission was not granted');
  expect(request).toHaveBeenCalledTimes(1);
 });
 it.each([[send,email].join(' '),[send,'openid'].join(' ')])('rejects incomplete identity scopes: %s',async scope=>{
  await expect(connect({scope,access_token:'synthetic-token'})).rejects.toThrow('Google account identification permission was not granted');
  expect(request).toHaveBeenCalledTimes(1);
 });
 it('rejects a provider denial and an absent access token before verifying identity',async()=>{
  await expect(connect({error:'access_denied'})).rejects.toThrow('Google did not authorize');
  expect(request).toHaveBeenCalledTimes(1);
  await vi.resetModules();
  await expect(connect({scope:[send,'openid',email].join(' ')})).rejects.toThrow('did not return a mailbox access token');
  expect(request).toHaveBeenCalledTimes(1);
 });
});
