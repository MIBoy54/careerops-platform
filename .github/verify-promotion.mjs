import {readFileSync} from 'node:fs'
const {GITHUB_REPOSITORY, GITHUB_BASE_REF, GITHUB_REF_NAME, GITHUB_EVENT_PATH, GH_TOKEN}=process.env
const branch=GITHUB_BASE_REF||GITHUB_REF_NAME
const source={qa:'develop',demo:'qa',main:'demo'}[branch]
const event=JSON.parse(readFileSync(GITHUB_EVENT_PATH))
const release=JSON.parse(readFileSync('.github/release.json'))
const assert=(ok,message)=>{if(!ok)throw Error(message)}
async function api(path){
 const response=await fetch('https://api.github.com/repos/'+GITHUB_REPOSITORY+'/'+path,{headers:{Authorization:'Bearer '+GH_TOKEN,Accept:'application/vnd.github+json'}})
 if(!response.ok)throw Error('Could not verify '+path+' ('+response.status+')')
 return response.json()
}
async function receipt(sha,optional=false){
 const files=await api('contents/.github?ref='+sha)
 if(optional&&!files.some(f=>f.name==='release.json'))return {version:0}
 const file=await api('contents/.github/release.json?ref='+sha)
 return JSON.parse(Buffer.from(file.content,'base64').toString())
}
if(source||branch==='develop'){
 const previous=await receipt(event.pull_request?.base.sha||event.before,true)
 assert(Number.isSafeInteger(release.version)&&release.version>previous.version,'Advance the release number through DEV before promotion')
 assert(release.branch===branch,'Wrong destination in release receipt')
 if(source){
  const sha=(await api('branches/'+source)).commit.sha
  assert(sha===release.upstream,'Upstream changed. Validate the current '+source+' commit first')
  const runs=await api('actions/workflows/careerops-ci.yml/runs?event=push&branch='+source+'&per_page=1')
  const last=runs.workflow_runs[0]
  assert(last?.head_sha===sha&&last.conclusion==='success','Latest '+source+' gate has not passed')
  const upstream=await receipt(sha)
  assert(upstream.version===release.version&&upstream.branch===source,'Upstream release does not match')
  const tree=await api('git/trees/'+sha+'?recursive=1')
  assert(!tree.truncated,'Incomplete upstream tree')
  const {createHash}=await import('node:crypto')
  for(const path of ['ui/identity.css','ui/navigation.css','ui/login.html','ui/careerops-logo.png','ui/careerops-icon.svg','src/qualityGates.js','.github/verify-promotion.mjs']){
   const content=readFileSync(path)
   const oid=createHash('sha1').update('blob '+content.length+String.fromCharCode(0)).update(content).digest('hex')
   assert(tree.tree.find(f=>f.path===path)?.sha===oid,'Promote validated file '+path)
  }
 }
 console.log('Verified release '+release.version+' for '+branch)
}
