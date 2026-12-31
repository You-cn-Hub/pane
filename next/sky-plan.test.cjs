'use strict'
const assert=require('node:assert/strict')
const {propose,parse,argumentsForPlan}=require('./desktop/sky-plan.cjs')
const encode=(...steps)=>JSON.stringify({steps})
assert.equal(parse(encode('downloads','wait:2','app:Obsidian','label:好了'),'请启动Obsidian'),'打开下载；等待2秒；打开Obsidian；标注 好了')
for(const raw of ['{}','null','not-json','{"steps":["downloads"],"extra":1}',encode('app:Other'),encode('https://example.test'),encode('wait:2'),encode('label:test；打开下载'),encode('label:OK然后打开计算器'),encode('desktop','wait:8','downloads'),encode(...Array(7).fill('calculator')),encode('press:enter'),encode('app:..\\sample.exe'),encode('record')])assert.throws(()=>parse(raw,'请求'))
console.log('PASS planner JSON allowlist, no arbitrary tools or injected steps')
;(async()=>{
 const calls=[],controller=new AbortController(),signal=controller.signal
 const deps={find:async()=>{calls.push('find');return 'fixture.exe'},call:async(file,args,cwd,input)=>{
   calls.push(args[0])
   if(args[0]==='login')return 'Logged in using ChatGPT'
   assert.deepEqual(JSON.parse(input.split('\n').pop()),{request:'请帮我打开下载'})
   assert(!args.join(' ').includes('请帮我'))
   assert(!cwd.includes('P2.81-source'))
   return encode('downloads')
 }}
 const ask=async opts=>{assert.equal(opts.cancelId,0);assert.equal(opts.defaultId,0);return {response:1}}
 assert((await propose('测试',signal,async()=>({response:0}),deps)).cancelled)
 assert.deepEqual(calls,[])
 assert.deepEqual(await propose('请帮我打开下载',signal,ask,deps),{text:'打开下载'})
 assert.deepEqual(calls,['find','login','exec'])
 await assert.rejects(propose('测试',signal,ask,{...deps,call:async()=>'Logged in using API key'}),/ChatGPT/)
 controller.abort()
 assert((await propose('测试',signal,ask,deps)).cancelled)
 const args=argumentsForPlan()
 for(const flag of ['--ephemeral','--ignore-user-config','--no-read-memories','--no-subagents','read-only','features.shell_tool=false','features.computer_use=false','--output-schema'])assert(args.includes(flag))
 console.log('PASS explicit consent, subscription login, cancellation and isolated planning arguments')
})().catch(err=>{console.error(err);process.exitCode=1})
