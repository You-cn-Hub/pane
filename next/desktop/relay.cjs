const {randomUUID,createHash}=require('node:crypto')
const {session}=require('./a2a.cjs')
const slot=s=>s==='A'||s==='B'
const other=s=>s==='A'?'B':'A'
function relay(options={}){
 const agents={A:session({...options,remember:true}),B:session({...options,remember:true})}
 const cards={},replies=new Map()
 const recent=new Set()
 let repeat=null,latest=null
 let active=null
 return async function dispatch(action,input,emit=()=>{}){
   if(action==='disconnect'){
     if(active)active.stopped=true
     active=null
     replies.clear()
     latest=null
     recent.clear()
     repeat=null
     for(const key of ['A','B']){
       delete cards[key]
       agents[key]('disconnect')
     }
     return {status:'已断开'}
   }
   if(action==='stop'){
     const job=active
     if(!job||job.stopped)return {status:'未在运行'}
     job.stopped=true
     const stopped=job.between?{status:'已停止，未发送下一条'}:await agents[job.target]('stop')
     if(!job.report)return stopped
     const {route,results}=job.report
     const pending=job.between?[]:[{to:job.target,task:job.remote,status:stopped.status}]
     return {route,results:[...results,...pending],status:'已停止后续派单 · '+(results.length+pending.length<2?'第二项未发送':'保留已完成结果')}
   }
   if(active)return {status:'请等待当前操作完成'}
   if(!slot(input?.target))return {status:'请选择接收方'}
   const job=active={target:input.target,stopped:false}
   try{
     if(action==='discover'){
       if(cards[job.target])return {status:'更换地址前请先断开'}
       const result=await agents[job.target]('discover',input.url)
       if(job.stopped)return {status:'发现已停止'}
       if(result.card){
         if(result.card.endpoint===cards[other(job.target)]?.endpoint){
           await agents[job.target]('disconnect')
           return {status:'请选择不同的代理地址'}
         }
         cards[job.target]=result.card
       }
       return result
     }
     if(action==='checkTask'||action==='cancelChecked'){
       const k=job.target
       if(!latest||input.confirmed!==true||input.route!==latest.route||!latest.slots.has(k)||
          input.endpoint!==cards[k]?.endpoint)return {status:'请核对最近一次派单与地址'}
       const ticket=latest.ticket
       latest.ticket=null
       if(action==='cancelChecked'&&(!ticket||ticket.target!==k||ticket.id!==input.ticket||performance.now()>ticket.until))
         return {status:'请重新核对状态，未发送取消请求'}
       const result=await agents[k](action)
       if(!job.stopped&&action==='checkTask'&&result.verified&&['已提交','处理中'].includes(result.status)){
         latest.ticket={target:k,id:randomUUID(),until:performance.now()+30000}
         result.ticket=latest.ticket.id
       }
       return result
     }
     if(action==='divide'){
       const order=[job.target,other(job.target)]
       const tasks=order.map(k=>input.tasks?.[k])
       if(input.confirmed!==true||order.some(k=>!cards[k]||cards[k].endpoint!==input.endpoints?.[k])||
          tasks.some(t=>typeof t!=='string'||!t.trim()||t.length>4000))return {status:'请核对两个端点和各自的任务'}
       const fingerprint=createHash('sha256').update(JSON.stringify(['A','B'].map(k=>[cards[k].endpoint,input.tasks[k]]))).digest('hex')
       const previous=repeat
       repeat=null
       if(recent.has(fingerprint)&&(!previous||previous.key!==fingerprint||previous.target!==input.target||
          input.repeat!==previous.id||performance.now()>previous.until)){
         repeat={key:fingerprint,target:input.target,id:randomUUID(),until:performance.now()+60000}
         return {repeat:repeat.id,status:'本次连接已尝试派发这两项。未重复发送，请先核对两端状态。'}
       }
       recent.delete(fingerprint)
       recent.add(fingerprint)
       if(recent.size>30)recent.delete(recent.values().next().value)
       const route=randomUUID()
       const results=[]
       latest={route,slots:new Set()}
       job.report={route,results}
       for(const [i,to] of order.entries()){
         job.remote=undefined
         job.target=to
         job.between=false
         const round=i+1
         emit({route,round,from:'我',to,kind:'分工',value:tasks[i]})
         if(job.stopped)break
         const result=await agents[to]('dispatch',tasks[i],event=>{
           if(event.kind==='远端任务'&&!job.stopped){job.remote=event.value;latest.slots.add(to)}
           if(!job.stopped)emit({...event,route,round,from:to,to:'我'})
         })
         if(job.stopped)break
         results.push({to,status:result.status,reply:result.reply,task:result.task})
         job.between=true
         emit({route,round,from:to,to:'我',kind:'分工结果',value:result.status,hasReply:!!result.reply})
         if(!result.reply||i===1)break
         await new Promise(resolve=>setImmediate(resolve))
         if(job.stopped)break
       }
       const status=job.stopped?'已停止':results.length<2?'第一端未返回可用纯文本，未派发第二项':
         results[1].reply?'两项均已收到回复':'第二项未返回可用纯文本，请核对状态'
       return {route,results,status}
     }
     const {target,rounds,confirmed,endpoints,source,replyId}=input
     let body=input.text,from=source
     const pair=rounds>1||from!=='我'
     if(action!=='send'||confirmed!==true||!Number.isInteger(rounds)||rounds<1||rounds>4||
        !cards[target]||endpoints?.[target]!==cards[target].endpoint||
        (pair&&(!cards[other(target)]||endpoints?.[other(target)]!==cards[other(target)].endpoint))||
        (rounds>1&&input.share!==true))return {status:'请核对地址、轮数并确认'}
     if(from!=='我'){
       const selected=replies.get(replyId)
       if(from!==other(target)||selected?.source!==from||selected.text!==body)return {status:'请重新选择回复'}
     }
     if(typeof body!=='string'||!body.trim()||body.length>4000)return {status:'消息长度无效'}
     for(let round=1;round<=rounds;round++){
       const to=job.target
       emit({round,from,to,kind:'发送',value:body})
       const result=await agents[to]('send',body,event=>{
         if(!job.stopped)emit({...event,round,from:to,to:'我'})
       })
       if(job.stopped)return {status:'已停止'}
       const status='第 '+round+' / '+rounds+' 次 · '+to+' · '+result.status
       if(!result.reply)return {status:status+(round<rounds?'，停止转发':'')}
       const reply={source:to,text:result.reply}
       const id=randomUUID()
       replies.set(id,reply)
       if(replies.size>12)replies.delete(replies.keys().next().value)
       job.between=true
       emit({round,from:to,to:'我',kind:'可选回复',id,value:reply.text})
       if(round===rounds)return {status}
       // Give pending stop/disconnect IPC a turn before the next network call.
       await new Promise(resolve=>setImmediate(resolve))
       if(job.stopped)return {status:'已停止'}
       job.between=false
       from=to
       job.target=other(to)
       body=reply.text
     }
   }finally{if(active===job)active=null}
 }
}
module.exports={relay}
