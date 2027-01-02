'use strict'
if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
require('./desktop/temp.cjs').using('suite',async({dir})=>{
 const core=require('./desktop/bridge.cjs')(dir)
 try{
   const folder=name=>{const p=path.join(dir,name);fs.mkdirSync(p);return p}
   const put=(dir,name,body)=>{const p=path.join(dir,name);fs.writeFileSync(p,body);return p}
   const src=folder('src'),target=folder('target')
   await core.request({op:'pin',paths:[target]})
   const original=put(src,'A.txt','source'),other=put(target,'A.txt','before')
   const drop=paths=>core.request({op:'drop',paths,target,interactive:true})
   const resolve=(plan,choice)=>core.request({op:'resolve',token:plan.prompt.token,choice})
   const read=file=>fs.readFileSync(file,'utf8')
   const first=await drop([original])
   fs.renameSync(other,other+'.old')
   put(target,'A.txt','second')
   await assert.rejects(resolve(first,'keep'),/变化/)
   assert.equal(read(other),'second')
   assert.equal(read(original),'source')
   assert.equal(fs.readdirSync(target).length,2)
   await assert.rejects(resolve(first,'keep'),/失效/)
   console.log('PASS stale conflict rejects replaced target and token replay without copying')
   const second=put(src,'second.txt','new')
   put(target,'second.txt','original')
   const clean=put(src,'clean.txt','no conflict')
   const mixed=[original,second,clean]
   for(const choice of [[999999],[1,1],[]]){
     const invalid=await drop(mixed)
     await assert.rejects(resolve(invalid,choice),/无效/)
   }
   const chosen=await drop(mixed)
   const answer=await resolve(chosen,[chosen.prompt.conflicts[1].id])
   assert.equal(answer.skipped,1)
   assert.equal(answer.results.length,2)
   assert.equal(read(path.join(target,'second (2).txt')),'new')
   assert.equal(read(path.join(target,'second.txt')),'original')
   assert.equal(read(path.join(target,'clean.txt')),'no conflict')
   assert(!fs.existsSync(path.join(target,'A (2).txt')))
   console.log('PASS per-conflict selection, unchanged originals and non-conflicting delivery')
   const prior=folder('prior')
   await core.request({op:'pin',paths:[prior]})
   const resumeFile=put(prior,'recover.txt','source')
   const staged=await core.request({op:'drop',paths:[resumeFile]})
   const [id]=staged.added
   const failed=await core.request({op:'send',target:prior,ids:[id]})
   assert.equal(failed.rows.find(r=>r.id===id).resumeTo,prior)
   put(target,'recover.txt','target')
   const skipped=await resolve(await drop([resumeFile]),'skip')
   assert.equal(skipped.rows.find(r=>r.id===id).resumeTo,prior)
   assert.equal(read(resumeFile),'source')
   assert.equal(read(path.join(target,'recover.txt')),'target')
   const same=await core.request({op:'send',target:prior,ids:[id],interactive:true})
   assert.equal((await resolve(same,'skip')).rows.find(r=>r.id===id).resumeTo,undefined)
   console.log('PASS skipping conflict only removes recovery intent for that destination')
   const {Shelf}=await import('./shelf.mjs')
   const shelf=new Shelf(folder('race-db'))
   try{
     const out=folder('race-target')
     shelf.pin(out)
     const a=shelf.add(original),b=shelf.add(put(src,'B.txt','B'))
     const {plan}=await import('./desktop/conflicts.mjs')
     const sample=shelf.db.prepare('INSERT INTO items(path,stamp,bytes) VALUES(?,?,0)')
     shelf.db.exec('BEGIN')
     for(let i=0;i<1000;i++)sample.run(path.join(src,'missing-'+i),'unavailable')
     shelf.db.exec('COMMIT')
     let checked=0
     const scoped={list:ids=>{const rows=shelf.list(ids);checked+=rows.length;return rows}}
     plan(scoped,out,[b,a,b])
     assert.equal(checked,2)
     assert.deepEqual(shelf.list([b,a,b]).map(r=>r.id),[b,a])
     console.log('PASS preflight checks only 2 distinct selected rows out of 1002')
     put(out,'A.txt','old')
     let n=0
     const copied=shelf.send(out,[a,b],undefined,new Set([a]),()=>{
       if(++n===2)put(out,'B.txt','arrived')
       return true
     })
     assert.equal(read(copied[0].output),'source')
     assert.equal(copied[1].state,'failed')
     assert.match(copied[1].reason,/同名/)
     assert.equal(read(path.join(out,'B.txt')),'arrived')
     assert(!fs.existsSync(path.join(out,'B (2).txt')))
     assert.equal(read(path.join(src,'B.txt')),'B')
     console.log('PASS late unrelated collision cannot inherit keep-both authorization')
   }finally{shelf.close()}
 }finally{await core.close()}
}).catch(e=>{console.error(e);process.exitCode=1})
