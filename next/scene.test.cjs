const scene=require('./desktop/scene.cjs'),assert=require('node:assert/strict')
;(async()=>{
 const calls=[],records=[null,{id:1,name:'Editor',kind:'exe',exe:'C:/demo/A.exe'},{id:2,kind:'lnk',exe:'c:/demo/a.exe'},{id:3,kind:'exe',name:'Review',exe:'C:/demo/B.exe',review:1}]
 const run=(ids,target='')=>scene({groupId:1,ids,target,expected:ids.map(id=>records[id]?.exe)},{verify:()=>true,apps:{groups:()=>[{id:1,ids:[1,2,3]}],get:i=>records[i]},pins:['project'],activate:r=>calls.push(r.id),open:p=>calls.push(p)})
 for(const ids of [[1,3],[1,4],[1,1],[],Array(9).fill(1)])await assert.rejects(run(ids))
 await assert.rejects(run([1],'unknown'))
 assert.deepEqual(calls,[])
 assert.match(await run([1,2],'project'),/合并/)
 assert.deepEqual(calls,[1,'project'])
 const options={apps:{groups:()=>[{id:1,ids:[1]}],get:i=>records[i]},pins:['folder'],activate:()=>calls.push('run'),open:()=>calls.push('open')}
 const request={groupId:1,ids:[1],target:'folder',expected:[records[1].exe]}
 await assert.rejects(scene({...request,expected:['changed']},options),/路径已变化/)
 await assert.rejects(scene(request,{...options,verify:()=>{throw Error('gone')}}),/gone/)
 assert.deepEqual(calls,[1,'project'])
 let checks=0
 assert.match(await scene(request,{...options,verify:()=>{if(++checks===2)throw Error('gone')}}),/未完成/)
 assert.deepEqual(calls,[1,'project','run'])
 console.log('PASS stale app paths, folder preflight before launches and directory replacement before open')
 console.log('PASS scene group restrictions, duplicate targets and pinned folders')
})()
