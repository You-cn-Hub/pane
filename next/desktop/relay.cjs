const {randomUUID}=require('node:crypto')
const {session}=require('./a2a.cjs')
const slot=s=>s==='A'||s==='B'
const other=s=>s==='A'?'B':'A'
function relay(options={}){
 const agents={A:session({...options,remember:true}),B:session({...options,remember:true})}
 const cards={},replies=new Map()
 let active=null
 return async function dispatch(action,input,emit=()=>{}){
   if(action==='disconnect'){
     if(active)active.stopped=true
     active=null
     replies.clear()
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
     if(job.between)return {status:'已停止，未发送下一条'}
     return agents[job.target]('stop')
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
