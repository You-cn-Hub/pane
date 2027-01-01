if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),http=require('node:http'),{once}=require('node:events')
const {relay}=require('./desktop/relay.cjs')
const messages=[],errors=[],endpoints={},servers=[],events=[]
const use=relay({timeout:2000})
let mode='',cancels=0,checks=0
async function mock(slot){
 const server=http.createServer((req,res)=>handle(req,res).catch(e=>{errors.push(e);res.destroy()}))
 servers.push(server)
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 endpoints[slot]='http://127.0.0.1:'+server.address().port+'/rpc'
 async function handle(req,res){
   const json=v=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(v))}
   if(req.method==='GET')return json({name:slot,capabilities:{streaming:true},supportedInterfaces:[
     {url:endpoints[slot],protocolVersion:'1.0',protocolBinding:'JSONRPC'}]})
   let raw=''
   for await(const chunk of req)raw+=chunk
   const {id,jsonrpc,params,method}=JSON.parse(raw)
   const contextId='context-'+slot,taskId='task-'+slot
   if(method==='GetTask'){
     checks++
     if(mode==='auth'||mode==='limit'){res.writeHead(mode==='auth'?401:429);return res.end('SECRET')}
     if(mode==='wrongRpc')return json({jsonrpc,id:id+1,result:{}})
     if(mode==='unsupported')return json({jsonrpc,id,error:{code:-32601,message:'SECRET'}})
     assert.equal(params.id,taskId)
     assert(!params.message&&!params.historyLength)
     return json({id,jsonrpc,result:{id:taskId,contextId:mode==='wrong'?'other':contextId,
       status:{state:mode==='running'?'TASK_STATE_WORKING':'TASK_STATE_COMPLETED'},metadata:{private:'SECRET'}}})
   }
   if(method==='CancelTask'){
     assert.equal(params.id,taskId)
     cancels++
     return json({id,jsonrpc,result:{id:taskId,contextId:mode==='badCancel'?'other':contextId,status:{state:'TASK_STATE_CANCELED'}}})
   }
   assert.equal(method,'SendStreamingMessage')
   const m=params.message
   assert.equal(m.role,'ROLE_USER')
   assert(!m.taskId&&!m.metadata&&!m.referenceTaskIds)
   assert(!m.contextId||m.contextId===contextId)
   assert.equal(m.parts.length,1)
   messages.push([slot,m.parts[0].text,m.contextId])
   const message={messageId:'reply',role:'ROLE_AGENT',contextId,parts:[{text:mode==='lines'?'first\r\nsecond':slot+'-'+messages.length}],metadata:{private:'SECRET'}}
   res.writeHead(200,{'Content-Type':'text/event-stream'})
   const send=result=>res.write('data: '+JSON.stringify({jsonrpc,id,result})+'\n\n')
   if(mode==='error'||mode==='wait'||mode==='mixed'||slot==='A'){
     send({task:{id:taskId,contextId,status:{state:'TASK_STATE_WORKING',message:{role:'ROLE_AGENT',parts:[{text:'intermediate'}]}}}})
     if(mode==='wait'||mode==='waitA'&&slot==='A')return
     send({artifactUpdate:{taskId,contextId,artifact:{artifactId:'f',parts:[{url:'file:///private.txt'}]}}})
     if(mode==='mixed')message.parts.push({url:'https://example.invalid/no'})
     send({statusUpdate:{taskId,contextId,status:{state:mode==='error'?'TASK_STATE_FAILED':'TASK_STATE_COMPLETED',message}}})
   }else send({message})
   res.end()
 }
}
const request={source:'我',target:'A',text:'正文',rounds:1,confirmed:true,endpoints}
const send=(options={},callback=e=>events.push(e))=>use('send',{...request,...options},callback)
async function run(){
 try{
   await mock('A');await mock('B')
   assert((await use('discover',{target:'A',url:endpoints.A})).card)
   assert(!(await use('discover',{target:'B',url:endpoints.A})).card)
   assert((await use('discover',{target:'B',url:endpoints.B})).card)
   for(const bad of [{confirmed:false},{rounds:0},{rounds:5,share:true},{rounds:2},{rounds:2.5,share:true},
     {endpoints:{A:endpoints.B}},{source:'B',replyId:'fake'},{text:'x'.repeat(4001)}])await send(bad)
   assert.equal(messages.length,0)
   console.log('PASS two loopback agents, duplicate rejection, explicit consent, target binding and hard limits')
   await send()
   const selected=events.find(e=>e.kind==='可选回复')
   assert.equal(selected.value,'A-1')
   assert(events.some(e=>e.from==='A'&&e.kind==='回复'&&e.value==='intermediate'))
   const forward={source:'A',target:'B',text:selected.value,replyId:selected.id}
   await send({...forward,text:'altered'})
   await send({...forward,target:'A'})
   await send(forward)
   assert.deepEqual(messages,[['A','正文',undefined],['B','A-1',undefined]])
   console.log('PASS manual forward of selected reply only, no metadata, working text, URL or artifact')
   const result=await send({rounds:4,share:true})
   assert.match(result.status,/4 \/ 4/)
   assert.deepEqual(messages.slice(2),[['A','正文','context-A'],['B','A-3','context-B'],['A','B-4','context-A'],['B','A-5','context-B']])
   assert.deepEqual(events.filter(e=>e.kind==='发送').slice(-4).map(e=>e.from+e.to),['我A','AB','BA','AB'])
   console.log('PASS four sends exactly, direction labels and per-agent context isolation')
   for(mode of ['error','mixed']){
     const before=messages.length
     assert.match((await send({rounds:4,share:true})).status,/停止转发/)
     assert.equal(messages.length,before+1)
   }
   mode=''
   const checkpoint=messages.length
   let stopped
   await send({rounds:4,share:true},e=>{if(e.kind==='可选回复')stopped=use('stop')})
   assert.match((await stopped).status,/未发送下一条/)
   assert.equal(messages.length,checkpoint+1)
   console.log('PASS stopping at a round boundary prevents dispatch to the next agent')
   mode='wait'
   const before=messages.length,live=Promise.withResolvers()
   const pending=send({rounds:4,share:true},e=>{if(e.kind==='状态')live.resolve()})
   await Promise.race([live.promise,pending.then(()=>assert.fail('no stream'))])
   assert.match((await send()).status,/等待/)
   assert.match((await use('stop')).status,/确认取消/)
   await pending
   assert.equal(cancels,1)
   assert.equal(messages.length,before+1)
   await use('disconnect')
   mode=''
   for(const target of ['A','B'])await use('discover',{target,url:endpoints[target]})
   await send(forward)
   assert.equal(messages.length,before+1)
   await send()
   assert.equal(messages.at(-1)[2],undefined)
   mode='lines'
   await send()
   const multiline=events.at(-1)
   assert.equal(multiline.value,'first\nsecond')
   await send({...forward,replyId:multiline.id,text:multiline.value})
   assert.equal(messages.at(-1)[1],'first\nsecond')
   console.log('PASS Windows multiline replies match the textarea preview during forwarding')
   mode=''
   const pair={confirmed:true,endpoints,tasks:{A:'only A',B:'only B'},target:'B'}
   const initial=messages.length
   await use('divide',{...pair,confirmed:false})
   await use('divide',{...pair,endpoints:{A:endpoints.B,B:endpoints.A}})
   assert.equal(messages.length,initial)
   const log=[]
   const report=await use('divide',pair,e=>log.push(e))
   assert.deepEqual(messages.slice(initial),[['B','only B',undefined],['A','only A',undefined]])
   assert.equal(report.results.length,2)
   assert.equal(report.results[0].task,undefined)
   assert.equal(report.results[1].task,'task-A')
   assert.equal(log.filter(e=>e.kind==='远端任务').length,1)
   assert(!JSON.stringify(report).match(/context-|SECRET/))
   console.log('PASS dispatch distinguishes local route, direct replies and remote task identity')
   assert(report.route&&log.every(e=>e.route===report.route))
   const query={confirmed:true,target:'A',endpoint:endpoints.A,route:report.route}
   for(const change of [{confirmed:false},{target:'B',endpoint:endpoints.B},{route:'old'},{endpoint:endpoints.B}])
     await use('checkTask',{...query,...change})
   assert.equal(checks,0)
   mode='wrong'
   assert(!(await use('checkTask',query)).verified)
   mode=''
   assert.deepEqual(await use('checkTask',query),{status:'已完成',verified:true})
   assert.equal(checks,2)
   for(const [kind,label] of [['auth','授权'],['limit','受限'],['unsupported','不支持'],['wrongRpc','编号不符']]){
     mode=kind
     const failure=await use('checkTask',query)
     assert(failure.status.includes(label)&&!failure.status.includes('SECRET'),failure.status)
   }
   assert.equal(checks,6)
   mode=''
   assert((await use('checkTask',query)).verified)
   const priorCancel=cancels
   mode='running'
   const {ticket}=await use('checkTask',query)
   assert(ticket)
   await use('cancelChecked',{...query,ticket,confirmed:false})
   await use('cancelChecked',{...query,ticket,route:'old'})
   assert.equal(cancels,priorCancel)
   mode='badCancel'
   assert.match((await use('cancelChecked',{...query,ticket})).status,/未确认/)
   await use('cancelChecked',{...query,ticket})
   assert.equal(cancels,priorCancel+1)
   mode='running'
   const fresh=await use('checkTask',query)
   assert.equal((await use('cancelChecked',{...query,ticket:fresh.ticket})).status,'代理已确认取消')
   mode=''
   assert.equal(cancels,priorCancel+2)
   console.log('PASS one-use cancellation only after verified working state, rejects wrong context')
   console.log('PASS redacted authorization, rate, method and RPC errors with manual recovery')
   assert.equal(messages.length,initial+2)
   console.log('PASS GetTask is opt-in, route and endpoint bound, context checked and status only')
   const challenge=await use('divide',{...pair,target:'A'})
   assert(challenge.repeat)
   const retry=await use('divide',{...pair,repeat:challenge.repeat})
   assert(retry.repeat)
   assert.equal(messages.length,initial+2)
   const interrupted=await use('divide',{...pair,repeat:retry.repeat},e=>{if(e.kind==='分工结果')use('stop')})
   assert.equal(interrupted.results.length,1)
   assert.equal(messages.length,initial+3)
   assert((await use('divide',{...pair,repeat:retry.repeat})).repeat)
   assert.equal(messages.length,initial+3)
   console.log('PASS duplicate dispatch guard binds order, consumes confirmation and refuses replay')
   mode='error'
   pair.tasks.A='different task'
   const failed=await use('divide',pair)
   assert.equal(failed.results.length,1)
   assert.equal(messages.length,initial+4)
   console.log('PASS independent tasks, private contexts, route identity, reversed order, abort and failure boundary')
   pair.tasks.B='different retry'
   mode='waitA'
   let stopping
   const partial=await use('divide',pair,e=>{
     if(e.round===2&&e.kind==='状态')stopping=use('stop')
   })
   const halted=await stopping
   assert.equal(halted.route,partial.route)
   assert.equal(halted.results[0].reply,partial.results[0].reply)
   assert.equal(halted.results[1].task,'task-A')
   assert.match(halted.results[1].status,/确认取消/)
   assert.equal(messages.length,initial+6)
   console.log('PASS stopping a second dispatch retains the first reply and remote cancellation evidence')
   assert.deepEqual(errors,[])
   console.log('PASS error and mixed-content stop, cancel during SSE, concurrency guard, clear stale replies and context')
 }finally{
   await use('disconnect')
   for(const s of servers){s.close();s.closeAllConnections()}
 }
}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})
module.exports={mock,servers,endpoints,messages,errors,use,setMode:value=>{mode=value}}
if(require.main===module){
 const log=require('./desktop/dispatch-log.js')
 let saved
 const storage={getItem:()=>saved,setItem:(_,v)=>saved=v}
 for(let i=1;i<=32;i++)log.save(storage,{route:require('node:crypto').randomUUID(),results:[{to:'A',reply:'private',task:'remote'}]},'A',i)
 assert.equal(log.read(storage).length,30)
 assert(!/private|remote/.test(saved))
 saved='[{}]'
 assert.throws(()=>log.read(storage))
 console.log('PASS bounded dispatch metadata without text, task IDs or arbitrary status')
}
if(require.main===module){
 const log=require('./desktop/dispatch-log.js')
 const route=require('node:crypto').randomUUID()
 let raw
 const db={getItem:()=>raw,setItem:(_,v)=>raw=v}
 log.save(db,{route,results:[{to:'A'},{to:'B',reply:true}]},'B',1)
 assert.equal(log.read(db)[0].A,'未确认')
 const snapshot=log.read(db)[0]
 assert.equal(log.review(snapshot,86400000),'待核对')
 assert.match(log.review(snapshot,86400001),/24 小时/)
 assert.match(log.review(snapshot,0),/时间异常/)
 assert.equal(log.review({...snapshot,A:'等待输入'},2),'待核对')
 assert.equal(log.review({...snapshot,A:'确认取消'},2),'')
 console.log('PASS local review flags pending and stale snapshots without changing outcome')
 log.save(db,{route,results:[{to:'A',status:'任务失败'},{to:'B',reply:'private'}]},'B',1)
 assert.equal(log.read(db).length,1)
 assert.equal(log.read(db)[0].A,'失败')
 assert(!raw.includes('private'))
 console.log('PASS checkpoint progress and final status replace one local route')
}
