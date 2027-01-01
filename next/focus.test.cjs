if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const {activate}=require('./desktop/focus.cjs')
const assert=require('node:assert/strict')
;(async()=>{
 const r={exe:'C:/Apps/Editor.exe',name:'Editor'}
 let rows=[],chosen='',started=0
 const probe=async(exe,key)=>{if(!key)return rows;chosen=key}
 const click=(responses=[],app=r)=>activate(app,async opts=>{assert.equal(opts.cancelId,0);return {response:responses.shift()}},()=>started++,probe)
 await click()
 rows=[{id:'first',title:'一'}]
 await click()
 assert.equal(chosen,'first')
 await click([],{...r,args:'project'})
 assert.equal(started,2)
 rows.push(...['two','three','four','five'].map(id=>({id,title:id})))
 await click([0])
 assert.equal(chosen,'first')
 await click([6,2])
 assert.equal(chosen,'five')
 await click([1])
 assert.equal(started,3)
 await assert.rejects(activate(r,()=>({response:2}),()=>started++,async (exe,key)=>{if(!key)return rows;throw Error()}),/无法切回/)
 assert.equal(started,3)
 console.log('PASS launch, focus, cancel, page, explicit new, argument and stale target')
 let calls=[]
 await activate(r,null,()=>assert.fail(),async(...args)=>{
   calls.push(args)
   return [{id:'one',state:'visible'},{id:'helper',state:'hidden'}]
 },'toggle')
 assert.deepEqual(calls,[[r.exe,'list','scan'],[r.exe,'one','toggle']])
 await assert.rejects(activate(r,null,()=>assert.fail(),async()=>[{running:true}],'toggle'),/已运行/)
 console.log('PASS tri-state selection and protection against duplicate background launch')
 const {manage}=require('./desktop/focus.cjs')
 const actions=[]
 const select=(answers,record=r)=>manage(record,opts=>{
   assert.equal(opts.defaultId,0)
   assert.equal(opts.cancelId,0)
   return {response:answers.shift()}
 },(exe,id,action)=>id?actions.push([id,action]):rows)
 assert.equal(await select([1,3,0]),false)
 assert.deepEqual(actions,[])
 await select([5,1,2])
 await select([2,3,1])
 assert.deepEqual(actions,[['five','minimize'],['two','close']])
 await assert.rejects(select([],{...r,review:true}))
 await assert.rejects(select([],{...r,exe:process.execPath}))
 console.log('PASS window menu paging, review guard, own process exclusion and explicit close confirmation')
})()
