if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const {snapshot,read}=require('./desktop/codex.cjs')
const {session,valid}=require('./desktop/quota.cjs')
const {view}=require('./desktop/quota.js')
const {manual,importPage}=require('./desktop/quota.js')
const fee={object:'organization.costs.result',amount:{currency:'usd',value:0.000012},api_key_id:'private'}
const page={object:'page',has_more:true,data:[{object:'bucket',start_time:1000,end_time:2000,results:[fee]}]}
const imported=importPage(page)
assert.equal(imported.rows[0].value,'USD 0.000012')
assert.match(imported.source,/后页/)
assert(!JSON.stringify(imported).includes('private'))
assert.throws(()=>importPage({...page,data:[...page.data,...page.data]}))
const {conflicts}=require('./desktop/quota.js')
const period=(start,end,value)=>importPage({...page,data:[{...page.data[0],start_time:start,end_time:end,results:[{...fee,amount:{currency:'usd',value}}]}]})
const split={...imported,rows:[...period(500,600,1).rows,...period(700,800,2).rows]}
assert.equal(conflicts({...split,rows:[...split.rows].reverse()},[split]),'duplicate')
assert.equal(conflicts(period(600,700,1),[split]),'')
assert.equal(conflicts(period(599,700,1),[split]),'overlap')
assert.equal(conflicts(period(600,701,1),[split]),'overlap')
assert.equal(conflicts(period(400,900,1),[split]),'overlap')
assert.equal(conflicts({...split,scope:'B'},[split]),'')
assert.equal(conflicts({...split,title:'OpenAI API 用量'},[split]),'')
console.log('PASS billing overlap, reordered duplicates, disjoint intervals, adjacent boundaries, scopes and usage separation')
const {renewal}=require('./desktop/quota.js')
const plan=renew=>manual({title:'Demo',cycle:'每年',amount:'0',currency:'usd',renew})
const due=plan('2028-03-01')
assert.match(renewal(due,new Date(2028,1,29,23,59)).text,/USD 0 .*每年.*明天续费/)
assert.match(renewal(due,new Date(2028,2,1)).text,/今天续费/)
assert.match(renewal(due,new Date(2028,2,2)).text,/扣款未知/)
assert.equal(renewal(due,new Date(2028,1,23)).soon,true)
assert.equal(renewal(due,new Date(2028,1,22)).soon,false)
assert.match(renewal(plan('')).text,/续费日未知/)
assert.equal(renewal(imported),null)
assert.throws(()=>plan('2027-02-29'),/续费日期无效/)
assert.throws(()=>plan('2027-13-01'),/续费日期无效/)
console.log('PASS subscription list, local calendar, leap day, due soon, unknown renewal and unverified charge')
const usage={object:'organization.usage.completions.result',input_tokens:11,output_tokens:2,num_model_requests:1}
page.data[0].results=[usage,fee]
assert.throws(()=>importPage(page))
page.data[0].results=[usage]
assert.match(importPage(page).rows[0].value,/输入 11/)
{
 const usageLine=(read,write)=>importPage({...page,data:[{...page.data[0],results:[{...usage,input_cached_tokens:read,input_cache_write_tokens:write,project_id:'secret'}]}]})
 assert.deepEqual(usageLine(null,null),importPage(page))
 assert.match(usageLine(0,undefined).rows[0].value,/读取 0、写入 未知/)
 assert.match(usageLine(9,2).rows[0].value,/输入 11.*已含缓存读取 9、写入 2/)
 assert(!JSON.stringify(usageLine(3,1)).includes('secret'))
 for(const pair of [[-1,1],[10,2],[1,0.1],['2',0],[null,12]])assert.throws(()=>usageLine(...pair))
 assert.equal(conflicts(usageLine(9,2),[importPage(page)]),'overlap')
 console.log('PASS API cache read and write subsets, unknowns and legacy overlap protection')
}
assert.throws(()=>manual({title:'Plan',cycle:'每月',amount:'-1',currency:'USD'}))
assert.equal(manual({title:'Plan',cycle:'每月',amount:'0',currency:'USD'}).rows[0].value,'USD 0')
console.log('PASS separate subscription, costs and usage, no identifiers, pagination and overlap validation')
const cli=require('./desktop/quota.cjs')
Promise.all([cli.verify('codex.exe'),cli.verify('C:/fake/codex.cmd'),cli.discover(AbortSignal.abort())]).then(results=>{
 assert.deepEqual(results,[null,null,null])
 console.log('PASS CLI discovery rejects relative names, wrappers and cancellation')
})
const now=1800000000000
const {allowance,windowLabel}=require('./desktop/quota.js')
const sampleWindow={title:'demo',hours:'5',remaining:'0',reset:new Date(now+3600000).toISOString()}
const sampleReading=allowance(sampleWindow,now)
assert.match(windowLabel(sampleReading,now),/0%/)
assert.match(windowLabel(sampleReading,now+3600000),/未知/)
for(const invalid of [{remaining:'101'},{hours:'0'},{remaining:''},{reset:new Date(now-1000).toISOString()},{reset:new Date(now+36000000).toISOString()}])
 assert.throws(()=>allowance({...sampleWindow,...invalid},now))
console.log('PASS manual quota validation, zero balance and expiration without guessing reset')
const short={windowDurationMins:300,usedPercent:90,resetsAt:now/1000+3600}
const week={windowDurationMins:10080,usedPercent:75,resetsAt:now/1000+86401}
const result={accountId:'private',rateLimitsByLimitId:{codex:{primary:week,secondary:short},other:{primary:short}}}
{
 const credits={hasCredits:true,unlimited:false,balance:'12.3400',private:'secret'}
 const check=patch=>snapshot({rateLimits:{credits:{...credits,...patch}}},now)
 assert.equal(check({}).credits,'12.3400')
 assert.equal(check({unlimited:true}).credits,'不限量')
 assert.equal(check({balance:null,hasCredits:false}).credits,'无可用余额')
 assert(!JSON.stringify(check({balance:'secret'})).includes('secret'))
 console.log('PASS Codex credit balance is independent, decimal and redacted')
}
{
 const limits=fields=>snapshot({rateLimits:fields,ordinaryUsageAllowed:false},now)
 assert.match(limits({rateLimitReachedType:'workspace_owner_credits_depleted'}).limitNotice,/所有者余额/)
 assert.match(limits({rateLimitReachedType:'secret'}).limitNotice,/原因未知/)
 assert(!JSON.stringify(limits({rateLimitReachedType:'secret'})).includes('secret'))
 assert.match(limits({spendControlReached:true,rateLimitReachedType:'rate_limit_reached'}).limitNotice,/速率.*支出/)
 console.log('PASS allowlisted workspace, spend and rate limits with unknown fallback')
}
{
 const individualLimit={used:'0.000001',limit:'unlimited',remainingPercent:100,resetsAt:short.resetsAt,private:'secret'}
 const cap=patch=>snapshot({rateLimits:{individualLimit:{...individualLimit,...patch}}},now).spend
 assert.equal(cap({}).unit,'Credits')
 assert(!('left' in cap({})))
 assert.equal(cap({unit:'usd',limit:'10',remainingPercent:0}).left,0)
 for(const bad of [{unit:'other'},{used:'secret'},{resetsAt:0},{limit:'NaN'}])assert.equal(cap(bad),undefined)
 assert(!JSON.stringify(cap({})).includes('secret'))
 console.log('PASS spend controls preserve units, reject invalid data and ignore uncapped percentage')
}
{
 const grant={expiresAt:short.resetsAt,title:'secret',description:'private'}
 const get=(availableCount,credits)=>snapshot({rateLimits:{},rateLimitResetCredits:{availableCount,credits}},now).resets
 assert.deepEqual(get(3,[grant]),{count:3,expiry:short.resetsAt*1000,complete:false})
 assert.deepEqual(get(1,[{expiresAt:null}]),{count:1,complete:true})
 assert.deepEqual(get(0,null),{count:0})
 assert.equal(get(-1,[]),undefined)
 assert.deepEqual(get(1,[{expiresAt:'secret'}]),{count:1})
 console.log('PASS reset credits count, partial expiry details and stripped metadata')
}
{
 const other={limitId:'spark',primary:week,limitName:'secret',credits:{balance:'secret'}}
 const separate=snapshot({rateLimitsByLimitId:{codex:{primary:short},spark:other,wrong:other}},now)
 assert.deepEqual(separate.models,[{id:'spark',windows:{10080:{remaining:25,reset:week.resetsAt*1000}}}])
 assert(!JSON.stringify(separate).includes('secret'))
 assert.equal(separate.windows[10080],undefined)
 const many=Object.fromEntries(Array.from({length:12},(_,i)=>['m'+i,{...other,limitId:'m'+i}]))
 assert.equal(snapshot({rateLimitsByLimitId:{codex:{primary:short},...many}},now).models.length,8)
 console.log('PASS independent named buckets require matching IDs and bounded display fields')
}
const data=snapshot(result,now)
assert.deepEqual(data,{status:'ok',updatedAt:now,windows:{300:{remaining:10,reset:now+3600000},10080:{remaining:25,reset:now+86401000}},restricted:false})
assert(!JSON.stringify(data).includes('private'))
const rows=view(data,now)
assert(rows.every(r=>r.low))
assert.match(rows[0].detail,/01:00:00/)
assert.match(rows[1].detail,/1 天 00:00:01/)
assert(view(data,now+600000).every(r=>r.label==='未知'&&!r.low))
const reset=snapshot({rateLimits:{primary:{...short,resetsAt:now/1000+1},secondary:week}},now)
assert.deepEqual(view(reset,now+1000).map(r=>r.label),['未知','剩余 25%'])
assert.equal(snapshot({rateLimits:{primary:{...week,usedPercent:100}}},now).windows[10080].remaining,0)
console.log('PASS independent reversed windows, low thresholds, countdown, stale and per-window reset')
for(const bad of [{usedPercent:-1},{usedPercent:101},{usedPercent:'50'},{resetsAt:null},{resetsAt:now},{windowDurationMins:15}]){
 assert.equal(snapshot({rateLimits:{primary:{...short,...bad}}}).status,'unavailable')
}
for(const invalid of [{rateLimits:{primary:short,secondary:short}},{rateLimitsByLimitId:{other:{primary:week}}},
 {rateLimits:{limitId:'spark',primary:short}},{rateLimits:{individualLimit:{remainingPercent:50}}},null]){
 assert.equal(snapshot(invalid).status,'unavailable')
}
assert.equal(snapshot({ordinaryUsageAllowed:false,rateLimits:{primary:short}}).restricted,true)
console.log('PASS reject unknown, duplicate, non-Codex, provider spend and malformed windows')
const exe='C:\\Program Files\\Codex\\codex.exe'
for(const invalid of ['codex.exe','C:\\codex.cmd','C:\\x.exe','\\\\host\\share\\codex.exe'])assert(!valid(invalid))
assert(valid(exe))
// Real child process, synthetic stdio server. The fake rejects any methods outside the read handshake.
assert.equal(snapshot({rateLimits:{primary:short,planType:'plus'}}).plan,'Plus')
for(const planType of ['private','constructor',null,['plus']]){
 const sample=snapshot({accountId:'private',rateLimits:{primary:short,planType}})
 assert.equal(sample.plan,undefined)
 assert(!JSON.stringify(sample).includes('private'))
}
assert.equal(snapshot({rateLimits:{planType:'plus'}}).status,'unavailable')
console.log('PASS allowlisted CLI plan, no raw identity or plan-only success')
const fake=String.raw`
const readline=require('node:readline')
const send=o=>console.log(JSON.stringify(o))
let step=0
const mode=process.argv[1]
readline.createInterface({input:process.stdin}).on('line',line=>{
 const r=JSON.parse(line)
 const method=['initialize','initialized','account/rateLimits/read'][step++]
 if(r.method!==method)process.exit(3)
 if(step===1){
   if(!r.params.clientInfo.name)process.exit(4)
   send({method:'notice',params:{message:'private'}})
   send({id:99,error:{message:'ignore'}})
   process.stdout.write('{"id":1,')
   setTimeout(()=>console.log('"result":{}}'),5)
 }else if(step===2){
   if(r.id!=null)process.exit(5)
 }else{
   if(mode==='hang')return
   if(mode==='bad')return console.log('not-json')
   if(mode==='oversize')return process.stdout.write('x'.repeat(1100000))
   if(mode==='exit')return process.exit(6)
   if(mode==='auth')return send({id:r.id,error:{message:'not logged in private info'}})
   if(mode==='ticket')return send({id:r.id,error:{message:'private incident 40102'}})
   if(mode==='http')return send({id:r.id,error:{message:'HTTP 401 private'}})
   if(mode==='old')return send({id:r.id,error:{code:-32601}})
   send({id:r.id,method:'request',params:{}})
   send({id:r.id,result:{accountId:'private',rateLimits:{limitId:'codex',primary:{windowDurationMins:300,resetsAt:1900000000,usedPercent:35}}}})
 }
})`
async function exercise(mode,expected){
 const controller=new AbortController()
 let child,closed
 const result=await read(exe,controller.signal,{timeout:mode==='hang'?200:4000,launch:(file,args,options)=>{
   assert.equal(file,exe)
   assert.deepEqual(args,['-c','model_provider="openai"','app-server','--listen','stdio://'])
   assert.equal(options.shell,false)
   child=spawn(process.execPath,['-e',fake,mode==='abort'?'hang':mode],{stdio:options.stdio})
   closed=once(child,'close')
   if(mode==='abort')child.stdout.once('data',()=>controller.abort())
   return child
 }})
 assert.equal(result.status,expected,mode)
 assert(!JSON.stringify(result).includes('private'))
 if(mode==='ok')assert.equal(result.windows[300].remaining,65)
 await closed
}
async function testPanel(){
 const fs=require('node:fs'),vm=require('node:vm')
 let t=now,tick
 const doc={hidden:false}
 const ui=vm.runInNewContext(fs.readFileSync('./desktop/quota.js','utf8')+';paneQuota',{
   module:{exports:{}},document:doc,Date:class extends Date{static now(){return t}},
   setInterval(fn){tick=fn;return 1},clearInterval(){tick=null}})
 const nodes={}
 const $=k=>nodes[k]??={classList:{toggle(){}},checked:false,showModal(){this.open=true},close(){this.open=false;this.onclose?.()}}
 const actions=[]
 ui.attach($,{quota:async action=>{actions.push(action);return {...data,connected:true,updatedAt:t}}})
 $('openQuota').onclick()
 assert.deepEqual(actions,[])
 await $('quotaStart').onclick()
 t+=330000;tick()
 assert.deepEqual(actions,['connect'])
 $('quotaPoll').checked=true
 doc.hidden=true;tick();assert.equal(actions.length,1)
 doc.hidden=false;tick();tick()
 assert.deepEqual(actions,['connect','refresh'])
 await Promise.resolve()
 t+=299000;tick();assert.equal(actions.length,2)
 $('quotaClose').onclick()
 assert.equal(tick,null)
 assert.equal($('quotaPoll').checked,false)
 assert.deepEqual(actions,['connect','refresh','disconnect'])
 assert.match($('quotaValue0').textContent,/未知/)
 let done
 ui.attach($,{quota:action=>action==='connect'?Promise.resolve({...data,connected:true,updatedAt:t}):
   action==='disconnect'?Promise.resolve():new Promise(resolve=>{done=resolve})})
 $('openQuota').onclick()
 await $('quotaStart').onclick()
 const refresh=$('quotaStart').onclick()
 assert.match($('quotaValue0').textContent,/上次 剩余 10%/)
 assert.match($('quotaStatus').textContent,/非实时/)
 done({status:'timeout',connected:true})
 await refresh
 assert.match($('quotaStatus').textContent,/超时.*历史/)
 assert.match($('quotaTime').textContent,/上次成功查询/)
 t+=600000;tick()
 assert.match($('quotaValue0').textContent,/未知/)
 assert.equal($('quotaTime').textContent,'')
 const fresh=$('quotaStart').onclick()
 done({...data,connected:true,updatedAt:t})
 await fresh
 const auth=$('quotaStart').onclick()
 done({status:'auth',connected:true})
 await auth
 assert.match($('quotaValue1').textContent,/未知/)
 const late=$('quotaStart').onclick()
 $('quotaClose').onclick()
 done({...data,connected:true,updatedAt:t})
 await late
 assert.match($('quotaValue0').textContent,/未知/)
 console.log('PASS quota timeout history labelled, expiry, auth reset and late response isolation')
 console.log('PASS mock clock polling disabled by default, visible only, rate interval, close clears data and timer')
}
async function run(){
 await testPanel()
 for(const [mode,status] of Object.entries({ok:'ok',auth:'auth',ticket:'unavailable',http:'auth',old:'unsupported',bad:'protocol',exit:'failed',oversize:'protocol',hang:'timeout',abort:'cancelled'}))await exercise(mode,status)
 const missing=await read(exe,new AbortController().signal,{launch:()=>spawn(require('node:path').join(__dirname,'test-missing-codex.exe'))})
 assert.equal(missing.status,'missing')
 console.log('PASS local stdio handshake, split JSON, notifications, auth, unsupported, exit, size limit, timeout, cancellation and child cleanup')
 let count=0
 const action=session(async()=>exe,{read:(file,signal)=>new Promise(resolve=>{
   count++
   signal.addEventListener('abort',()=>resolve({status:'cancelled'}))
 })})
 assert.equal((await action('refresh')).status,'offline')
 const pending=action('connect')
 await Promise.resolve()
 assert.equal((await action('refresh')).status,'busy')
 assert.equal((await action('disconnect')).connected,false)
 assert.deepEqual(await pending,{status:'cancelled',connected:false})
 assert.equal(count,1)
 assert.equal((await action('refresh')).status,'offline')
 let provide
 const late=session(()=>new Promise(resolve=>{provide=resolve}),{read:()=>assert.fail('cancelled picker')})
 const picker=late('connect')
 await late('disconnect')
 provide(exe)
 assert.equal((await picker).connected,false)
 assert.equal((await session(async()=>null)('connect')).status,'offline')
 assert.equal((await session(async()=>'C:\\codex.cmd')('connect')).status,'invalid')
 console.log('PASS opt-in only, no concurrent reads, cancellation during native picker and disconnect')
}
run().catch(e=>{console.error(e);process.exitCode=1})

{
 const {reschedule}=require('./desktop/quota.js')
 const old={...manual({title:'计划',cycle:'每月',currency:'USD',amount:'20'}),scope:'个人',id:'one'}
 const [next]=reschedule([old],old,'2032-02-29',42)
 assert.equal(next.time,42)
 assert.equal(next.rows[0].value,old.rows[0].value)
 assert.throws(()=>reschedule([old],old,'2031-02-29'))
 assert.throws(()=>reschedule([next],old,'2032-04-01'))
 assert.throws(()=>reschedule([old,{...next,id:'two'}],old,'2032-02-29'))
 console.log('PASS subscription renewal edit, invalid dates, stale original and duplicates')
}
{
 const {category}=require('./desktop/quota.js')
 assert.equal(category(due,new Date(2028,1,23)),'soon')
 assert.equal(category(due,new Date(2028,1,22)),'later')
 assert.equal(category(due,new Date(2028,2,2)),'past')
 assert.equal(category(plan('')),'unknown')
 assert.equal(category(imported),'api')
 assert.equal(category({reset:123}),'windows')
 console.log('PASS ledger filters distinguish seven-day boundary, elapsed, unknown, usage and API')
}
{
 const {readings}=require('./desktop/quota.js')
 const a={...sampleReading,scope:'个人',time:now-2000,remaining:32}
 const b={...a,time:now-1000,remaining:20}
 const c={...a,scope:'工作'},d={...a,reset:a.reset+3000}
 const labels=readings([a,b,c,d],now)
 assert.match(labels.get(a),/历史/)
 assert.match(labels.get(b),/最新.*20%.*-12 个百分点/)
 for(const x of [c,d])assert(!labels.get(x).includes('百分点'))
 assert.match(readings([b],b.reset).get(b),/当前未知/)
 assert.match(readings([a],now-3000).get(a),/异常/)
 console.log('PASS exact-window quota history, scope isolation, clock rollback and expiry')
}
