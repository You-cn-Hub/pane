const http=require('node:http')
const {Readable}=require('node:stream')
const {randomUUID}=require('node:crypto')
const {address,validate,textPolicy,CardError}=require('./endpoint.js')
// Use a direct numeric loopback connection with no proxy, cookies or redirects.
function local(url,signal,body,type,max){
 return new Promise((resolve,reject)=>{
   const req=http.request({hostname:'127.0.0.1',port:url.port,path:url.pathname,agent:false,signal,
     method:body?'POST':'GET',headers:{'A2A-Version':'1.0',Accept:type,...(body?{'Content-Type':'application/json'}:{})}},res=>{
     if(res.statusCode!==200||res.headers['content-type']?.split(';')[0].trim()!==type){
       const code=res.statusCode
       res.destroy()
       const problem=new CardError(code>=300&&code<400?'已拒绝重定向':code===401||code===403?'服务要求认证或拒绝访问':code===404?'未找到 /.well-known/agent-card.json':code===200?'服务未返回 JSON 卡片':'服务返回 HTTP '+code)
       problem.httpStatus=code
       reject(problem)
       return
     }
     let size=0
     const stream=Readable.toWeb(res).pipeThrough(new TransformStream({transform(chunk,controller){
       size+=chunk.byteLength
       if(size>max)throw new CardError('卡片超过 64 KiB')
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
 let input
 try{input=address(raw)}catch{throw new CardError('请填写有效的本机地址')}
 const response=await local(new URL('/.well-known/agent-card.json',input),signal,null,'application/json',65536)
 const card=await response.json()
 const endpoint=validate(input,card)
 const name=clean(card.name,80).trim()
 if(!name)throw new CardError('无有效代理名称')
 const {JsonRpcTransportFactory}=await import('@a2a-js/sdk/client')
 const diagnostic={reason:''}
 const transport=await new JsonRpcTransportFactory({fetchImpl:(url,init)=>{
   if(url!==endpoint.href||init.method!=='POST')throw Error()
   const method=JSON.parse(init.body).method
   if(!['SendStreamingMessage','CancelTask','GetTask'].includes(method))throw Error()
   const response=local(endpoint,init.signal,init.body,method!=='SendStreamingMessage'?'application/json':'text/event-stream',524288)
   if(method==='SendStreamingMessage')return response
   return response.then(async res=>{
     const raw=await res.text(),rpc=JSON.parse(raw)
     if(rpc.jsonrpc!=='2.0'||rpc.id!==JSON.parse(init.body).id){
       diagnostic.reason='响应编号不符，请核实服务'
       throw Error()
     }
     if('error' in rpc){
       diagnostic.reason=rpc.error?.code===-32601?'代理不支持状态查询，请到代理端查看':
         rpc.error?.code===-32001?'代理找不到任务，请核对服务是否重启':'代理拒绝查询，请到代理端核对'
       throw Error()
     }
     return new Response(raw,{headers:res.headers})
   },e=>{
     if(e instanceof CardError)diagnostic.reason=[401,403].includes(e.httpStatus)?'代理要求授权，请在官方客户端核对，勿粘贴密钥':
       e.httpStatus===429?'查询受限，请稍后手动核对':'查询接口不可用，请核对代理地址'
     throw e
   })
 }}).create(endpoint.href,card)
 return {transport,diagnostic,info:{name,policy:textPolicy(card),endpoint:endpoint.href,version:clean(card.version,40),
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
   if(!job.task&&job.isolated)post('远端任务',displayTask(id))
   job.task=id;job.context=v.contextId
   job.track?.(id,v.contextId)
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
function displayTask(id){
 return /^[A-Za-z0-9_.:-]{1,128}$/.test(id)?id:'标识已隐藏'
}
function session({timeout=60000,lookup=8000,remember=false}={}){
 let agent=null,active=null,tracked=null
 return async (action,value,emit=()=>{})=>{
   if(action==='disconnect'){
     agent=tracked=null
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
   if(action==='checkTask'||action==='cancelChecked'){
     const cancel=action==='cancelChecked'
     if(!agent||!tracked)return {status:'没有可核对的任务'}
     const {id,context}=tracked
     const {diagnostic}=agent
     diagnostic.reason=''
     const deadline=AbortSignal.timeout(5000)
     const job=active={controller:new AbortController()}
     try{
       const {TaskState}=await import('@a2a-js/sdk')
       if(active!==job)throw Error()
       const task=await agent.transport[cancel?'cancelTask':'getTask'](cancel?{id,tenant:''}:{id,tenant:'',historyLength:0},
         {signal:AbortSignal.any([job.controller.signal,deadline])})
       const state=states[TaskState[task.status?.state]]
       if(active!==job||job.controller.signal.aborted||task.id!==id||task.contextId!==context||!state)throw Error()
       if(cancel){
         if(task.status.state!==TaskState.TASK_STATE_CANCELED)throw Error()
         return {status:'代理已确认取消',verified:true}
       }
       return {status:state,verified:true}
     }catch{
       if(cancel)return {status:'未确认取消，请重新核对代理状态'}
       const reason=deadline.aborted?'查询超时，请稍后手动核对':diagnostic.reason||'未验证响应，请到代理端查看'
       return {status:'核对失败 · '+reason+' · 未重发'}
     }
     finally{job.controller.abort();if(active===job)active=null}
   }
   const isolated=action==='dispatch'
   if(!isolated&&action!=='discover'&&action!=='send')return {status:'无效操作'}
   const find=action==='discover'
   if(!find&&(!agent||typeof value!=='string'||!value.trim()||value.length>4000))return {status:'请先发现代理并输入消息'}
   const job=active={controller:new AbortController(),isolated}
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
     if(isolated){
       tracked=null
       job.track=(id,context)=>{if(active===job)tracked={id,context}}
     }
     const status=await stream(isolated?{...agent,context:undefined}:agent,value,job,emit)
     if(job.controller.signal.aborted)throw Error()
     if(!isolated&&remember&&job.context&&['已收到回复','已完成'].includes(status))agent.context=job.context
     return {status,reply:job.reply,...(isolated&&job.task?{task:displayTask(job.task)}:{})}
   }catch(e){
     if(find&&!job.controller.signal.aborted){
       const reason=e instanceof CardError?e.message:e.code==='ECONNREFUSED'?'本机服务未监听此端口':e instanceof SyntaxError?'卡片 JSON 无效':'无法读取兼容卡片'
       return {status:'发现失败 · '+reason}
     }
     return {...(isolated&&job.task?{task:displayTask(job.task)}:{}),status:expired?'已超时，代理可能仍在运行':job.controller.signal.aborted?'已停止接收':
       find?'发现失败，请检查本机地址、无认证的 A2A 1.0 与流式能力':'响应错误或流中断，未确认任务完成'}
   }finally{
     clearTimeout(timer)
     job.controller.abort()
     if(active===job&&!job.cancel)active=null
   }
 }
}
module.exports={session,address}
