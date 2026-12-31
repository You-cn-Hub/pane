'use strict'
const assert=require('node:assert/strict')
const {plan,install}=require('./desktop/sky.cjs')
for(const q of ['打开下载文件夹','open downloads','Open my downloads folder'])assert.equal(plan(q).key,'downloads')
assert.equal(plan('打开计算器').key,'calculator')
assert.equal(plan('标注 休息一下').detail,'休息一下')
assert.equal(plan('label Hello').detail,'Hello')
assert.equal(plan('识别控件').kind,'inspect')
console.log('PASS Opensky bilingual parsing, known folders, desktop labels and control inspection')
const a={name:'Example',sceneReady:1,exe:'C:\\Example.exe',id:1}
assert.equal(plan('打开Example',[a]).id,1)
for(const rows of [[a,a],[{...a,sceneReady:0}],[]])assert.equal(plan('打开Example',rows),undefined)
for(const q of ['press ctrl+a','click','type abc','打开下载然后删除','record 3','open https://example.test','打开 C:\\file','label a\nb','a'.repeat(170)])assert.equal(plan(q,[a]),undefined)
console.log('PASS no raw keyboard, recording, path or arbitrary command execution, no ambiguous launch')
;(async()=>{
 let handle,opened=[],rows=[a],launches=0
 const frame={},event={senderFrame:frame,sender:{isFocused:()=>true}}
 install({ipcMain:{handle:(k,h)=>handle=h},app:{once(){},getPath:key=>key},
   fromBar:e=>e.senderFrame===frame,blocked:()=>false,apps:{list:()=>rows,get:()=>rows[0]},
   shell:{openPath:async p=>{opened.push(p);return ''}},launcher:{activate:async()=>{launches++}}})
 assert((await handle({},'preview','打开下载')).error)
 assert((await handle(event,'execute','打开下载')).error)
 await handle(event,'preview','打开下载')
 assert((await handle(event,'execute','打开计算器')).error)
 await handle(event,'preview','打开下载')
 await handle(event,'stop')
 assert((await handle(event,'execute','打开下载')).error)
 assert.deepEqual(opened,[])
 await handle(event,'preview','打开下载')
 assert((await handle(event,'execute','打开下载')).done)
 assert.deepEqual(opened,['downloads'])
 await handle(event,'preview','打开Example')
 rows=[{...a,exe:'C:\\Other.exe'}]
 assert((await handle(event,'execute','打开Example')).error)
 assert.equal(launches,0)
 console.log('PASS Dock frame, exact preview, cancel, execution and changed app identity')
})().catch(e=>{console.error(e);process.exitCode=1})
