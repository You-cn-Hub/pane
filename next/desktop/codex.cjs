const {spawn}=require('node:child_process')
const path=require('node:path')
const decimal=s=>typeof s==='string'&&/^(?:0|[1-9]\d{0,17})(?:\.\d{1,12})?$/.test(s)
const minutes=[300,10080]
function readWindows(data){
 const windows={}
 for(const length of minutes){
   const rows=[data.primary,data.secondary].filter(w=>w?.windowDurationMins===length)
   if(rows.length!==1)continue
   const {usedPercent,resetsAt}=rows[0]
   if(!Number.isFinite(usedPercent)||usedPercent<0||usedPercent>100)continue
   if(!Number.isSafeInteger(resetsAt)||resetsAt<=0||resetsAt>=1e11)continue
   windows[length]={remaining:Math.round((100-usedPercent)*100)/100,reset:resetsAt*1000}
 }
 return windows
}
function snapshot(result,now=Date.now()){
 const buckets=result?.rateLimitsByLimitId
 const legacy=result?.rateLimits
 const data=buckets?.codex??(buckets==null||legacy?.limitId==='codex'?legacy:null)
 if(!data||(data.limitId!=null&&data.limitId!=='codex'))return {status:'unavailable'}
 const windows=readWindows(data)
 const extra={}
 const c=data.credits
 if(typeof c?.hasCredits==='boolean'&&typeof c.unlimited==='boolean'){
   extra.credits=c.unlimited?'不限量':decimal(c.balance)?c.balance:c.hasCredits?'有余额，数值未知':'无可用余额'
 }
 const reason=new Map([
   ['rate_limit_reached','已达速率上限'],
   ['workspace_owner_credits_depleted','工作区所有者余额已耗尽'],
   ['workspace_member_credits_depleted','工作区成员余额已耗尽'],
   ['workspace_owner_usage_limit_reached','工作区所有者用量已达上限'],
   ['workspace_member_usage_limit_reached','工作区成员用量已达上限']
 ]).get(data.rateLimitReachedType)
 const limits=[]
 if(reason)limits.push(reason)
 if(data.spendControlReached===true)limits.push('已达支出上限')
 if(result.ordinaryUsageAllowed===false&&!limits.length)limits.push('常规用量受限，具体原因未知')
 if(limits.length)extra.limitNotice=limits.join(' · ')
 const cap=data.individualLimit
 if(cap&&decimal(cap.used)&&(decimal(cap.limit)||cap.limit==='unlimited')&&
    [undefined,'credit','usd'].includes(cap.unit)&&Number.isSafeInteger(cap.resetsAt)&&cap.resetsAt>0&&cap.resetsAt<1e11){
   const unit=cap.unit==='usd'?'USD':'Credits'
   extra.spend={unit,used:cap.used,limit:cap.limit,reset:cap.resetsAt*1000}
   if(cap.limit!=='unlimited'&&Number.isFinite(cap.remainingPercent)&&cap.remainingPercent>=0&&cap.remainingPercent<=100)
     extra.spend.left=cap.remainingPercent
 }
 const resets=result.rateLimitResetCredits
 if(Number.isSafeInteger(resets?.availableCount)&&resets.availableCount>=0){
   const count=resets.availableCount
   extra.resets={count}
   const rows=resets.credits
   if(count&&Array.isArray(rows)&&rows.length<=count&&rows.length<=500){
     const dates=rows.map(r=>r?.expiresAt)
     if(dates.every(t=>t===null||(Number.isSafeInteger(t)&&t>0&&t<1e11))){
       const finite=dates.filter(t=>t!==null)
       if(finite.length)extra.resets.expiry=Math.min(...finite)*1000
       extra.resets.complete=rows.length===count
     }
   }
 }
 const models=[]
 if(buckets&&typeof buckets==='object'&&!Array.isArray(buckets)){
   for(const [id,bucket] of Object.entries(buckets)){
     if(id==='codex'||bucket?.limitId!==id||!/^[a-z0-9][a-z0-9_.-]{0,47}$/i.test(id))continue
     const separate=readWindows(bucket)
     if(Object.keys(separate).length)models.push({id,windows:separate})
     if(models.length===8)break
   }
 }
 if(models.length)extra.models=models
 if(!Object.keys(windows).length&&!Object.keys(extra).length)return {status:'unavailable'}
 const plan=new Map([['free','Free'],['plus','Plus'],['pro','Pro'],['team','Team'],
   ['business','Business'],['enterprise','Enterprise'],['edu','Edu']]).get(data.planType)
 if(plan)extra.plan=plan
 return {status:'ok',updatedAt:now,windows,...extra,restricted:result.ordinaryUsageAllowed===false}
}
function read(file,signal,{launch=spawn,timeout=30000}={}){
 if(signal.aborted)return Promise.resolve({status:'cancelled'})
 return new Promise(resolve=>{
   let child,done=false,buffer='',bytes=0,expected=1
   const fail=status=>finish({status})
   const cancel=()=>fail('cancelled')
   const timer=setTimeout(()=>fail('timeout'),timeout)
   function finish(value){
     if(done)return
     done=true
     clearTimeout(timer)
     signal.removeEventListener('abort',cancel)
     if(child){
       child.stdin.destroy()
       if(child.exitCode===null&&!child.killed)child.kill()
     }
     resolve(value)
   }
   function send(message){
     if(!done)child.stdin.write(JSON.stringify(message)+'\n')
   }
   function line(text){
     if(!text.trim())return
     let reply
     try{reply=JSON.parse(text)}catch{return fail('protocol')}
     if(!reply||typeof reply!=='object'||Array.isArray(reply))return fail('protocol')
     // Ignore unrelated events. Never answer requests from the child.
     if(reply.method!==undefined||reply.id!==expected)return
     if(reply.error!=null){
       const message=typeof reply.error.message==='string'?reply.error.message:''
       if(reply.error.code===-32601)return fail('unsupported')
       if(reply.error.code===401||/\b(?:not logged in|unauthenticated|sign in|login required|401 unauthorized)\b|^401$|\b(?:http(?:\/[0-9.]+)?|status(?: code)?)[: ]+401\b/i.test(message))return fail('auth')
       return fail('unavailable')
     }
     if(!reply.result||typeof reply.result!=='object'||Array.isArray(reply.result))return fail('protocol')
     if(expected===2)return finish(snapshot(reply.result))
     expected=2
     send({method:'initialized'})
     send({method:'account/rateLimits/read',id:2})
   }
   try{
     child=launch(file,['-c','model_provider="openai"','app-server','--listen','stdio://'],{
       shell:false,windowsHide:true,cwd:path.dirname(file),stdio:['pipe','pipe','ignore']
     })
   }catch(e){return fail(e.code==='ENOENT'?'missing':'failed')}
   signal.addEventListener('abort',cancel,{once:true})
   child.on('error',e=>fail(e.code==='ENOENT'?'missing':'failed'))
   child.on('close',()=>fail('failed'))
   child.stdin.on('error',()=>fail('failed'))
   child.stdout.on('error',()=>fail('failed'))
   child.stdout.setEncoding('utf8')
   child.stdout.on('data',chunk=>{
     if(done)return
     bytes+=Buffer.byteLength(chunk)
     if(bytes>1024*1024)return fail('protocol')
     buffer+=chunk
     let end
     while(!done&&(end=buffer.indexOf('\n'))!==-1){
       const text=buffer.slice(0,end)
       buffer=buffer.slice(end+1)
       line(text)
     }
   })
   send({method:'initialize',id:1,params:{clientInfo:{name:'pane_next',title:'Pane Next',version:require('../package.json').version}}})
 })
}
module.exports={read,snapshot}
