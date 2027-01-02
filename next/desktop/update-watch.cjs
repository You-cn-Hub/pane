'use strict'
const fs=require('node:fs'),path=require('node:path')
const hour=3600000
function watch(home,{installed=false,check=require('./releases.cjs').check,now=Date.now,busy,offer}){
 const file=path.join(home,installed?'installer-release-watch.json':'release-watch.json')
 let state={enabled:!installed},timer,request,stopped=false
 try{
   const data=JSON.parse(fs.readFileSync(file,'utf8'))
   if(typeof data?.enabled!=='boolean')throw Error()
   state=data
 }catch(e){if(e.code!=='ENOENT')state.enabled=false}
 function save(patch){
   const next={...state,...patch}
   const tmp=file+'.'+require('node:crypto').randomUUID()
   fs.writeFileSync(tmp,JSON.stringify(next),{flag:'wx'})
   fs.renameSync(tmp,file)
   state=next
 }
 function record(tag,choice){
   const second=state.later===tag
   save({seen:tag,ignored:choice===2?tag:state.ignored,
     later:choice===0?tag:null,remind:choice===0&&!second?now()+24*hour:0})
 }
 function enable(value){
   save({enabled:value})
   if(!value)request?.abort()
 }
 async function tick(){
   if(stopped||!state.enabled||request||now()<state.next||busy())return
   const job=request=new AbortController()
   const due=state.remind>0&&now()>=state.remind
   try{
     let info
     try{info=await check(job.signal,due?'':state.etag)}
     catch(e){
       if(job.signal.aborted)return
       const failures=Math.min(6,(state.failures||0)+1)
       const delay=Math.min(24*hour,Math.max(e.retryMs||0,2**(failures-1)*hour))
       save({failures,next:now()+delay})
       return
     }
     if(job.signal.aborted||stopped||!state.enabled||busy())return
     const p=info.preview
     const show=p?.newer&&(installed?p.installer:p.asset)&&p.tag!==state.ignored&&
       (p.tag!==state.seen||(due&&state.later===p.tag))
     save({next:now()+12*hour,failures:0,etag:info.etag||''})
     if(!show)return
     // Reserve this notification before showing it, including across a restart.
     save({seen:p.tag,remind:0})
     await offer(info)
   }finally{request=null}
 }
 function start(){
   if(timer||stopped)return
   const run=()=>{
     timer=setTimeout(run,5*60000)
     tick().catch(()=>{state.enabled=false})
   }
   timer=setTimeout(run,90000)
 }
 function stop(){stopped=true;clearTimeout(timer);request?.abort()}
 return {start,stop,tick,enable,record,get enabled(){return state.enabled}}
}
module.exports=watch
