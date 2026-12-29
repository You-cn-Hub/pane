const scene=require('./desktop/scene.cjs'),assert=require('node:assert/strict')
;(async()=>{
 const calls=[],records=[null,{id:1,name:'Editor',kind:'exe',exe:'C:/demo/A.exe'},{id:2,kind:'lnk',exe:'c:/demo/a.exe'},{id:3,kind:'exe',name:'Review',exe:'C:/demo/B.exe',review:1}]
 const run=(ids,target='')=>scene({groupId:1,ids,target},{apps:{groups:()=>[{id:1,ids:[1,2,3]}],get:i=>records[i]},pins:['project'],activate:r=>calls.push(r.id),open:p=>calls.push(p)})
 for(const ids of [[1,3],[1,4],[1,1],[],Array(9).fill(1)])await assert.rejects(run(ids))
 await assert.rejects(run([1],'unknown'))
 assert.deepEqual(calls,[])
 assert.match(await run([1,2],'project'),/合并/)
 assert.deepEqual(calls,[1,'project'])
 console.log('PASS scene group restrictions, duplicate targets and pinned folders')
})()
