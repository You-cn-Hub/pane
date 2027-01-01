'use strict'
if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict')
const {create}=require('./desktop/services.cjs')
async function test(){
 const home=require('fs').mkdtempSync(require('path').join(require('os').tmpdir(),'_pane-mcp-'))
 const row={id:1,name:'A',source:'private',kind:'exe',args:''}
 let prefs={mode:'glass',delay:160,edge:{auto:false,snap:true,size:40},
   dock:{skin:'crystal',dark:'crystal',size:44,alpha:20,blur:45,auto:true,snap:false,speed:100,inertia:45}}
 let launches=0,block=null
 const opts={home,port:0,apps:{list:()=>[row,{...row,id:2}],get:id=>id===1?row:id===2?{...row,id}:null},
   preferences:async v=>{if(v&&block)throw Object.assign(Error('hidden'),{code:block});return v?(prefs=v):prefs},mode:()=>'Pane',launch:()=>launches++,unread:()=>[{title:'x',body:'private'},{title:'private',read:true}],
   shelf:()=>[{path:'C:\\private\\a.txt',bytes:12}]}
 let service=create(opts)
 try{
   await service.resume()
   const admin=(...a)=>service.admin(...a)
   assert.equal((await admin('view')).enabled,false)
   const {url,apps}=await admin('toggle',true)
   const grants=['pane_launch','pane_shelf','pane_unread']
   await assert.rejects(admin('grant',{label:'test',grants}))
   const {token,clients}=await admin('grant',{label:'test',grants,targets:[apps[0]]})
   const post=(method,params,extra)=>fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...extra},body:JSON.stringify({method,params,jsonrpc:'2.0',id:1})})
   assert.equal((await post('ping',{}, {Authorization:''})).status,401)
   assert.equal((await post('ping',{}, {Origin:'https://example.org'})).status,403)
   const call=async(name,args={})=>(await (await post('tools/call',{name,arguments:args})).json()).result
   assert.equal((await call('pane_status')).isError,true)
   for(const name of ['pane_apps','pane_shelf','pane_unread']){
     const result=await call(name)
     assert.equal(result.isError,false)
     assert.equal(JSON.parse(result.content[0].text).total,1)
     assert(!JSON.stringify(result).includes('private'))
   }
   const launch=extra=>call('pane_launch',{appId:1,requestId:'abcdefgh',...extra})
   assert((await launch({appId:2})).isError)
   assert((await launch({args:'foo'})).isError)
   assert(!(await launch()).isError)
   assert.match((await launch()).content[0].text,/repeated/)
   assert((await launch({requestId:'different'})).isError)
   row.args='changed'
   assert((await launch()).isError)
   assert.equal(launches,1)
   assert.equal((await admin('view')).clients[0].stale,1)
   assert(!JSON.stringify(await admin('view')).includes(token))
   const id=clients[0].id
   await admin('grant',{id,label:'test',grants:['pane_status']})
   const version=require('./package.json').version.split('-')[0]
   assert.equal(JSON.parse((await call('pane_status')).content[0].text).version,'P'+version.slice(2))
   assert.equal((await (await post('initialize',{})).json()).result.serverInfo.version,version)
   console.log('PASS MCP status and handshake match package version')
   assert((await call('pane_apps')).isError)
   const tune=args=>call('pane_preferences',args)
   assert((await tune({action:'read'})).isError)
   await admin('grant',{id,label:'test',grants:['pane_preferences']})
   const unpack=async args=>JSON.parse((await tune(args)).content[0].text)
   const before=await unpack({action:'read'})
   const settings={...before.settings,delay:500}
   const change={action:'apply',revision:before.revision,settings}
   assert((await tune({...change,settings:{...settings,mode:'classic'}})).isError)
   assert((await tune({...change,settings:{...settings,dock:{...settings.dock,skin:'jade'}}})).isError)
   assert((await tune({...change,settings:{...settings,pins:[]}})).isError)
   assert((await tune({...change,settings:{...settings,edge:{...settings.edge,size:99}}})).isError)
   for(block of ['DOCK_DRAFT','CONTROL_DRAFT']){
     const refused=await tune(change)
     assert(refused.isError)
     assert.match(refused.content[0].text,/未保存/)
     assert.deepEqual(await unpack({action:'read'}),before)
   }
   block=null
   const after=await unpack(change)
   assert.deepEqual(await unpack({action:'apply',...after}),after)
   console.log('PASS AI respects draft locks and no-op reapply keeps undo')
   assert.deepEqual(after.settings,settings)
   assert((await tune(change)).isError)
   assert.deepEqual(await unpack({action:'undo',revision:after.revision}),before)
   console.log('PASS MCP preferences: opt-in, strict fields, ranges, revision check and undo')
   await admin('revoke',id)
   assert.equal((await post('ping')).status,401)
   service.close()
   service=create(opts);await service.resume()
   assert.equal((await admin('view')).enabled,true)
   assert.equal((await admin('toggle',false)).enabled,false)
   console.log('MCP access, data boundaries, idempotency, stale bindings, revocation and persistence OK')
 }finally{service.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
