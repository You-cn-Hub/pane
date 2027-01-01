if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const {session,address}=require('./desktop/a2a.cjs')
const assert=require('node:assert/strict'),http=require('node:http'),{once}=require('node:events')
const invalid=['http://localhost:1234','https://127.0.0.1:1234','http://127.0.0.1:80',
 'http://127.0.0.1:1234/?secret=x','http://127.0.0.1:1234/path/../x','http://user@127.0.0.1:1234',
 'http://127.0.0.1:1234#x','http://127.0.0.1:1234@host','http://127.1:1234','http://192.0.2.1:1234']
for(const raw of invalid)assert.throws(()=>address(raw))
const {profiles}=require('./desktop/endpoint.js')
const record={label:'Agent A',role:'资料检索',endpoint:'http://127.0.0.1:1234/rpc'}
assert.deepEqual(profiles([{...record,secret:'do not keep',trusted:true}]),[record])
for(const endpoint of invalid)assert.throws(()=>profiles([{...record,endpoint}]))
assert.throws(()=>profiles([record,{...record,label:'B'}]))
assert.throws(()=>profiles([{...record,role:'\u202eRole'}]))
assert.throws(()=>profiles(Array(25).fill(record)))
console.log('PASS local agent profiles reject duplicates, secrets in URLs and invalid roles')
let root,mode='',events=[],errors=[],requests=[]
async function handler(req,res){
 const json=data=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
 assert.equal(req.headers['a2a-version'],'1.0')
 assert(!req.headers.cookie&&!req.headers.authorization)
 if(mode==='redirect'){res.writeHead(302,{Location:root+'/unexpected'});return res.end()}
 if(req.method==='GET'){
   assert.equal(req.url,'/.well-known/agent-card.json')
   if(mode==='oversize')return json({name:'X'.repeat(66000)})
   return json({name:'Test',version:'1',description:'<b>untrusted</b>',skills:[{name:'example',securityRequirements:mode==='restricted'?[{}]:[]}],
     defaultInputModes:mode==='image'?['image/png']:['text/plain; charset=UTF-8'],
     capabilities:{streaming:mode!=='no-stream'},securityRequirements:mode==='auth'?[{}]:[],
     supportedInterfaces:[{protocolVersion:'1.0',protocolBinding:'JSONRPC',url:mode==='other'?'http://127.0.0.1:1234/x':root+'/rpc'}]})
 }
 assert.equal(req.url,'/rpc')
 let raw=''
 for await(const chunk of req)raw+=chunk
 const {id,jsonrpc,method,params}=JSON.parse(raw)
 assert.equal(jsonrpc,'2.0')
 const contextId='ctx',taskId='task'
 if(method==='CancelTask'){
   assert.equal(params.id,taskId)
   requests.push('cancel')
   return json({jsonrpc,id,result:{id:taskId,contextId,status:{state:'TASK_STATE_CANCELED'}}})
 }
 assert.equal(method,'SendStreamingMessage')
 assert.equal(req.headers.accept,'text/event-stream')
 assert.equal(params.message.role,'ROLE_USER')
 assert(!params.message.taskId&&!params.message.contextId)
 assert.deepEqual(params.message.parts,[{text:'测试'}])
 assert(!requests.includes(params.message.messageId))
 requests.push(params.message.messageId)
 res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8'})
 const send=result=>res.write('data: '+JSON.stringify({id,jsonrpc,result})+'\r\n\r\n')
 if(mode==='bad')return res.end('data: {broken}\n\n')
 if(mode==='direct'){
   send({message:{role:'ROLE_AGENT',messageId:'a',parts:[{text:'hello'}]}})
   return res.end()
 }
 res.write(': heartbeat\r\n\r\n')
 send({task:{id:taskId,contextId,status:{state:'TASK_STATE_SUBMITTED'}}})
 if(mode==='wait')return
 if(mode==='cut')return res.end()
 send({statusUpdate:{taskId,contextId,status:{state:'TASK_STATE_WORKING',message:{role:'ROLE_AGENT',parts:[{text:'处理中'}]}}}})
 send({artifactUpdate:{taskId,contextId,artifact:{artifactId:'doc',parts:[{text:'一'},{url:root+'/never'}]}}})
 setTimeout(()=>{
   send({artifactUpdate:{taskId,contextId,append:true,lastChunk:true,artifact:{artifactId:'doc',parts:[{text:'二'}]}}})
   send({statusUpdate:{taskId,contextId:mode==='mixed'?'other':contextId,status:{state:'TASK_STATE_COMPLETED'}}})
   res.end()
 },30)
}
async function test(){
 const server=http.createServer((req,res)=>handler(req,res).catch(e=>{errors.push(e);res.destroy()}))
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 root='http://127.0.0.1:'+server.address().port
 const use=session({timeout:1400})
 const send=()=>use('send','测试',e=>events.push(e.value))
 try{
   assert.match((await send()).status,/先发现/)
   const {preview}=require('./desktop/endpoint.js')
   const cardText=patch=>JSON.stringify({name:'test',capabilities:{streaming:true},supportedInterfaces:[{protocolVersion:'1.0',protocolBinding:'JSONRPC',url:root+'/rpc'}],...patch})
   assert.match(preview(root,cardText()),/未连接/)
   assert.match(preview(root,cardText({skills:[{outputModes:['audio/wav']}]})),/技能输出/)
   assert.match(preview(root,cardText({skills:[{security:[{}]}]})),/技能要求认证/)
   assert.match(preview(root,cardText({defaultOutputModes:['application/json']})),/默认输出/)
   assert.match(preview(root,cardText({defaultInputModes:['image/png','TEXT\/PLAIN']})),/输入已声明/)
   assert.match(preview(root,cardText()),/输入未知/)
   assert.match(preview(root+'/wrong',cardText()),/同源/)
   assert.match(preview(root,cardText({security:{}})),/认证/)
   assert.match(preview(root,cardText({supportedInterfaces:[]})),/JSON-RPC/)
   assert.match(preview(root,'界'.repeat(22000)),/64 KiB/)
   assert.match(preview(root,'{"secret":"hidden"'),/JSON/)
   assert.equal(requests.length,0)
   console.log('PASS offline card validation, path binding, malformed auth and byte cap')
   for(const [key,pattern] of Object.entries({restricted:/技能要求认证/,image:/默认输入/,redirect:/重定向/,oversize:/64 KiB/,auth:/认证/,other:/同源/,'no-stream':/SSE/})){
     mode=key
     const response=await use('discover',root)
     assert(!response.card)
     assert.match(response.status,pattern)
   }
   console.log('PASS discovery explains compatibility failures without exposing response bodies')
   mode=''
   assert(!(await use('discover',root+'/other')).card)
   const {card}=await use('discover',root)
   assert.match(card.policy,/输入已声明 · 输出未知/)
   console.log('PASS skill-level authorization and plaintext mode checks before dispatch')
   assert.equal(card.endpoint,root+'/rpc')
   assert.equal(requests.length,0)
   console.log('PASS A2A literal loopback, no redirect, same endpoint, auth and capability checks, discovery without sending')
   assert.equal((await send()).status,'已完成')
   assert.deepEqual(events,['已提交','处理中','处理中','一〔非文本内容已忽略〕','二','已完成'])
   mode='direct'
   assert.equal((await send()).status,'已收到回复')
   assert.equal(events.at(-1),'hello')
   console.log('PASS official SDK v1.0 JSON-RPC, streamed status, artifact chunks, ignored URL, fresh messages')
   for(mode of ['cut','bad','mixed','redirect'])assert.match((await send()).status,/响应错误/,mode)
   mode='wait'
   const first=Promise.withResolvers()
   const pending=use('send','测试',e=>first.resolve(e))
   await Promise.race([first.promise,pending.then(()=>{throw Error('no live update')})])
   assert.match((await send()).status,/等待/)
   assert.equal((await use('stop')).status,'代理已确认取消')
   await pending
   assert.equal(requests.at(-1),'cancel')
   assert.match((await send()).status,/超时/)
   await use('disconnect')
   assert.match((await send()).status,/先发现/)
   assert.deepEqual(errors,[])
   console.log('PASS live update before EOF, concurrent guard, cancel acknowledgement, timeout, stream error and isolation')
 }finally{await use('disconnect');server.close();server.closeAllConnections()}
}
test().catch(e=>{console.error(e);process.exitCode=1})

;(()=>{
 const {report}=require('./desktop/endpoint.js'),check=require('node:assert/strict')
 const u='http://127.0.0.1:8123'
 check.match(report(u,u+'/'),/相同/)
 check.match(report(u,''),/待发现/)
 check.match(report(u,u+'/b',{},{}),/核对身份/)
 for(const bad of ['https://example.org',u+'?token=PRIVATE','http://127.0.0.1:99999']){
   const msg=report(bad,'')
   check.match(msg,/请填本机/)
   check.doesNotMatch(msg,/PRIVATE/)
 }
 console.log('PASS offline A2A endpoint hints and redaction')
})()
