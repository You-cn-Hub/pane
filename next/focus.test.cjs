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
})()
