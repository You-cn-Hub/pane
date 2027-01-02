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
 }finally{await core.close()}
}).catch(e=>{console.error(e);process.exitCode=1})
