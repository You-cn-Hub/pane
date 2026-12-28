const http=require('node:http')
const {Readable}=require('node:stream')
const {randomUUID}=require('node:crypto')
function address(raw){
 if(typeof raw!=='string'||raw.length>512||!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}(?:\/[a-zA-Z0-9_.~/-]*)?$/.test(raw))throw Error()
 const url=new URL(raw)
 if(!url.port||url.port<1024||url.href!==(raw===url.origin?raw+'/':raw))throw Error()
 return url
}
// Use a direct numeric loopback connection with no proxy, cookies or redirects.
function local(url,signal,body,type,max){
 return new Promise((resolve,reject)=>{
   const req=http.request({hostname:'127.0.0.1',port:url.port,path:url.pathname,agent:false,signal,
     method:body?'POST':'GET',headers:{'A2A-Version':'1.0',Accept:type,...(body?{'Content-Type':'application/json'}:{})}},res=>{
     if(res.statusCode!==200||res.headers['content-type']?.split(';')[0].trim()!==type){
       res.destroy();reject(Error());return
     }
     let size=0
     const stream=Readable.toWeb(res).pipeThrough(new TransformStream({transform(chunk,controller){
       size+=chunk.byteLength
       if(size>max)throw Error()
       controller.enqueue(chunk)
     }}))
     resolve(new Response(stream,{headers:{'Content-Type':type}}))
   })
   req.on('error',reject)
   req.end(body)
 })
}
const clean=(value,n=4000)=>typeof value==='string'?value.slice(0,n).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,''):''
async function discover(raw,signal){
 const input=address(raw)
 const response=await local(new URL('/.well-known/agent-card.json',input),signal,null,'application/json',65536)
 const card=await response.json()
 const name=clean(card.name,80).trim()
 if(!name||!Array.isArray(card.supportedInterfaces)||card.capabilities?.streaming!==true||
    card.securityRequirements?.length||card.security?.length||card.capabilities.extensions?.some(e=>e.required))throw Error()
 const matched=card.supportedInterfaces.find(i=>{
   if(i?.protocolBinding!=='JSONRPC'||i.protocolVersion!=='1.0'||i.tenant)return false
   try{
     const target=address(i.url)
     return target.origin===input.origin&&(input.pathname==='/'||target.pathname===input.pathname)
   }catch{return false}
 })
 if(!matched)throw Error()
 const endpoint=address(matched.url)
 const {JsonRpcTransportFactory}=await import('@a2a-js/sdk/client')
 const transport=await new JsonRpcTransportFactory({fetchImpl:(url,init)=>{
   if(url!==endpoint.href||init.method!=='POST')throw Error()
   const method=JSON.parse(init.body).method
   if(!['SendStreamingMessage','CancelTask'].includes(method))throw Error()
   return local(endpoint,init.signal,init.body,method==='CancelTask'?'application/json':'text/event-stream',524288)
 }}).create(endpoint.href,card)
 return {transport,info:{name,endpoint:endpoint.href,version:clean(card.version,40),
   description:clean(card.description,250),skills:Array.isArray(card.skills)?card.skills.slice(0,8).map(s=>clean(s?.name,60)).filter(Boolean):[]}}
}
function parts(item){
 return (item?.parts||[]).map(p=>p.content?.$case==='text'?clean(p.content.value):'〔非文本内容已忽略〕').join('').slice(0,8000)
}
const states={TASK_STATE_SUBMITTED:'已提交',TASK_STATE_WORKING:'处理中',TASK_STATE_COMPLETED:'已完成',
 TASK_STATE_FAILED:'任务失败',TASK_STATE_CANCELED:'任务已取消',TASK_STATE_REJECTED:'请求被拒绝',
 TASK_STATE_INPUT_REQUIRED:'需要更多输入',TASK_STATE_AUTH_REQUIRED:'需要认证'}
async function stream(agent,text,job,emit){
 const {SendMessageRequest,TaskState,Role}=await import('@a2a-js/sdk')
 const params=SendMessageRequest.fromJSON({message:{messageId:randomUUID(),role:'ROLE_USER',contextId:agent.context,parts:[{text}]},
   configuration:{acceptedOutputModes:['text/plain']}})
 let count=0,total=0
 function post(kind,value){
   if(!value)return
   total+=value.length
   if(total>64000||++count>500)throw Error()
   emit({kind,value})
 }
 function finalReply(message){
   if(message?.role!==Role.ROLE_AGENT||!message.parts.every(p=>p.content?.$case==='text'))return
   if((message.contextId&&message.contextId!==job.context)||(message.taskId&&message.taskId!==job.task))return
   const body=message.parts.map(p=>p.content.value).join('').replace(/\r\n?/g,'\n')
   if(body.trim()&&body.length<=4000&&body===clean(body))job.reply=body
 }
 const artifact=a=>post('产物',parts(a))
 for await(const item of agent.transport.sendMessageStream(params,{signal:job.controller.signal})){
   if(job.controller.signal.aborted)throw Error()
   const {$case:type,value:v}=item.payload
   if(agent.context&&v.contextId!==agent.context)throw Error()
   if(type==='message'){
     if(v.contextId?.length>256)throw Error()
     job.context=v.contextId
     finalReply(v)
     if(job.task||v.role!==Role.ROLE_AGENT||!parts(v))throw Error()
     post('回复',parts(v))
     return '已收到回复'
   }
   const id=type==='task'?v.id:v.taskId
   if((!job.task&&type!=='task')||!id||id.length>256||!v.contextId||v.contextId.length>256||
      (job.task&&(job.task!==id||job.context!==v.contextId)))throw Error()
   job.task=id;job.context=v.contextId
   if(type==='artifactUpdate'){artifact(v.artifact);continue}
   if(type!=='statusUpdate'&&type!=='task')throw Error()
   const key=TaskState[v.status?.state],label=states[key]
   if(!label)throw Error()
   if(key==='TASK_STATE_COMPLETED')finalReply(v.status.message)
   post('状态',label)
   post('回复',parts(v.status.message))
   for(const a of v.artifacts||[])artifact(a)
   if(key!=='TASK_STATE_SUBMITTED'&&key!=='TASK_STATE_WORKING')return label
 }
 throw Error()
}
function session({timeout=60000,lookup=8000,remember=false}={}){
 let agent=null,active=null
 return async (action,value,emit=()=>{})=>{
   if(action==='disconnect'){
     agent=null
     active?.controller.abort()
     active?.cancel?.abort()
     active=null
     return {status:'已断开'}
   }
   if(action==='stop'){
     const job=active
     if(!job||job.cancel)return {status:'未在运行'}
     job.controller.abort()
     if(!job.task)return {status:'已停止接收，未确认代理任务已取消'}
     job.cancel=new AbortController()
     try{
       const result=await agent.transport.cancelTask({id:job.task,tenant:''},{signal:AbortSignal.any([job.cancel.signal,AbortSignal.timeout(3000)])})
       const {TaskState}=await import('@a2a-js/sdk')
       if(result.id===job.task&&result.contextId===job.context&&result.status?.state===TaskState.TASK_STATE_CANCELED)return {status:'代理已确认取消'}
     }catch{}
     finally{if(active===job)active=null}
     return {status:'已停止接收，未确认代理任务已取消'}
   }
   if(active)return {status:'请等待当前操作完成'}
   if(action!=='discover'&&action!=='send')return {status:'无效操作'}
   const find=action==='discover'
   if(!find&&(!agent||typeof value!=='string'||!value.trim()||value.length>4000))return {status:'请先发现代理并输入消息'}
   const job=active={controller:new AbortController()}
   let expired=false
   const timer=setTimeout(()=>{expired=true;job.controller.abort()},find?lookup:timeout)
   try{
     if(find){
       agent=null
       const found=await discover(value,job.controller.signal)
       if(job.controller.signal.aborted)throw Error()
       agent=found
       return {status:'已发现，请核对地址与身份',card:agent.info}
     }
     const status=await stream(agent,value,job,emit)
     if(job.controller.signal.aborted)throw Error()
     if(remember&&job.context&&['已收到回复','已完成'].includes(status))agent.context=job.context
     return {status,reply:job.reply}
   }catch{
     return {status:expired?'已超时，代理可能仍在运行':job.controller.signal.aborted?'已停止接收':
       find?'发现失败，请检查本机地址、无认证的 A2A 1.0 与流式能力':'响应错误或流中断，未确认任务完成'}
   }finally{
     clearTimeout(timer)
     job.controller.abort()
     if(active===job&&!job.cancel)active=null
   }
 }
}
module.exports={session,address}
