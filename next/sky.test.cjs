'use strict'
const assert=require('node:assert/strict')
const {plan,sequence,install}=require('./desktop/sky.cjs')
for(const q of ['打开下载文件夹','open downloads','Open my downloads folder'])assert.equal(plan(q).key,'downloads')
assert.equal(plan('打开计算器').key,'calculator')
assert.equal(plan('标注 休息一下').detail,'休息一下')
assert.equal(plan('label Hello').detail,'Hello')
assert.equal(plan('识别控件').kind,'inspect')
console.log('PASS Opensky bilingual parsing, known folders, desktop labels and control inspection')
const {rectangle}=require('./desktop/sky-ocr.cjs')
const area={x:-800,y:10,width:800,height:600},identity=p=>p
assert.deepEqual(rectangle(area,[10,40,300,100],identity),[-790,50,300,100])
assert.deepEqual(rectangle(area,[0,0,8,8],({x,y})=>({x:x*2,y:y*2})),[-1600,20,15,15])
for(const box of [null,[0,0,3,10],[0,-1,15,15],[710,0,91,12],[1,2,12.1,33],[1,2,33,NaN]]){
 assert.equal(rectangle(area,box,identity),null)
}
assert.equal(rectangle({x:0,y:0,width:4096,height:4096},[0,0,4096,4096],identity),null)
console.log('PASS local OCR selection bounds, negative coordinates and size limits')
const a={name:'Example',sceneReady:1,exe:'C:\\Example.exe',id:1}
assert.equal(plan('打开Example',[a]).id,1)
for(const rows of [[a,a],[{...a,sceneReady:0}],[]])assert.equal(plan('打开Example',rows),undefined)
for(const q of ['press ctrl+a','click','type abc','打开下载然后删除','record 3','open https://example.test','打开 C:\\file','label a\nb','a'.repeat(170)])assert.equal(plan(q,[a]),undefined)
console.log('PASS no raw keyboard, recording, path or arbitrary command execution, no ambiguous launch')
;(async()=>{
 const multi='打开下载，然后等待1秒，然后打开文档'
 assert.deepEqual(sequence(multi).steps.map(p=>p.kind),['system','wait','system'])
 assert.equal(sequence('open downloads then open documents').steps.length,2)
 assert.equal(sequence('识别控件').kind,'inspect')
 for(const text of ['打开下载然后删除','打开下载；','打开下载然后识别控件','等待5秒然后打开下载','打开下载然后等待9秒然后打开文档',Array(7).fill('打开下载').join('；')])assert.equal(sequence(text),undefined)
 console.log('PASS bilingual sequences, step limits and all-or-nothing parsing')
 let handle,opened=[],rows=[a],launches=0
 const frame={},event={senderFrame:frame,sender:{isFocused:()=>true}}
 install({ocr:async()=>{},ipcMain:{handle:(k,h)=>handle=h},app:{once(){},getPath:key=>key},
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
 const progress=[]
 event.sender.send=(op,i)=>progress.push([op,i])
 await handle(event,'preview',multi)
 const pending=handle(event,'execute',multi)
 await new Promise(r=>setTimeout(r,20))
 await handle(event,'stop')
 assert.match((await pending).error,/已完成 1\/3/)
 assert.deepEqual(progress,[['sky-progress',1]])
 assert.deepEqual(opened,['downloads','downloads'])
 const changed='打开下载；打开Example'
 await handle(event,'preview',changed)
 const execution=handle(event,'execute',changed)
 rows=[]
 assert.match((await execution).error,/目标已变化/)
 assert.equal(launches,0)
 const valid='打开下载，然后打开文档'
 await handle(event,'preview',valid)
 assert.match((await handle(event,'execute',valid)).done,/全部 2 步/)
 assert.deepEqual(opened.slice(-2),['downloads','documents'])
 console.log('PASS ordered execution, progress, mid-task cancellation and per-step target checks')
})().catch(e=>{console.error(e);process.exitCode=1})
