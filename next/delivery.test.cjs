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
   const {Shelf}=await import('./shelf.mjs')
   const shelf=new Shelf(folder('race-db'))
   try{
     const out=folder('race-target')
     shelf.pin(out)
     const a=shelf.add(original),b=shelf.add(put(src,'B.txt','B'))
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
