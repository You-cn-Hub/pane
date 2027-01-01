if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const sync=require('node:module').syncBuiltinESMExports
;(async()=>{
 const {Shelf}=await import('./shelf.mjs')
 const {previewPair,preparePair,pendingPairs}=await import('./desktop/transfer.mjs')
 const home=fs.realpathSync.native(require('node:os').tmpdir())
 const dir=path.join(home,'固定')
 fs.mkdirSync(dir)
 let shelf=new Shelf(home)
 try{
   shelf.pin(dir)
   shelf.db.exec('CREATE TABLE delivery_intent(item INTEGER PRIMARY KEY,stamp TEXT,destination TEXT,token TEXT)')
   for(const mode of ['decline','conflict','late','full','edit','cancel','crash','ok']){
     const file=path.join(home,mode+'.txt')
     fs.writeFileSync(file,'original')
     const id=shelf.add(file)
     const plan=previewPair(shelf,id,dir)
     const controller=new AbortController()
     const original=fs.copyFileSync
     fs.copyFileSync=(src,tmp,flags)=>{
       if(mode==='full')throw Object.assign(Error('disk full'),{code:'ENOSPC'})
       original(src,tmp,flags)
       if(mode==='late')fs.writeFileSync(plan.to,'occupant')
       if(mode==='edit')fs.appendFileSync(src,'!')
       if(mode==='cancel')controller.abort()
     }
     sync()
     try{
       const send=()=>preparePair(shelf,plan,mode==='decline'?1:true,controller.signal)
       if(mode==='conflict'){
         fs.writeFileSync(plan.to,'occupant')
         assert.throws(send,/同名/)
       }else if(mode==='crash'){
         shelf.db.exec("CREATE TRIGGER halt BEFORE UPDATE OF state ON items WHEN NEW.state='done' BEGIN SELECT RAISE(ABORT,'simulated exit'); END")
         assert.throws(send,/simulated exit/)
         shelf.close()
         shelf=new Shelf(home)
         shelf.db.exec('DROP TRIGGER halt')
         assert(pendingPairs(shelf).has(id))
         const evidence=shelf.interrupted(id)
         assert.equal(evidence.action,'done')
         assert.equal(shelf.recover(evidence),'done')
       }else{
         const results=send()
         if(mode==='decline')assert.deepEqual(results,[])
         else assert.equal(results[0].state,mode==='ok'?'done':mode==='cancel'?'ready':'failed')
       }
     }finally{fs.copyFileSync=original;sync()}
     assert.equal(fs.readFileSync(file,'utf8'),mode==='edit'?'original!':'original')
     if(['ok','crash'].includes(mode)){
       assert.equal(fs.readFileSync(plan.to,'utf8'),'original')
       assert.equal(pendingPairs(shelf).get(id),shelf.verifyPair(id).batch)
       assert.throws(()=>preparePair(shelf,plan,true))
     }else{
       assert(!pendingPairs(shelf).has(id))
       if(['late','conflict'].includes(mode))assert.equal(fs.readFileSync(plan.to,'utf8'),'occupant')
       else assert(!fs.existsSync(plan.to))
     }
     assert(!fs.readdirSync(dir).some(f=>f.endsWith('.part')))
   }
   console.log('PASS copy-only preparation, explicit approval, conflicts, full disk, edit, cancellation, restart and replay')
   const src=path.join(home,'changed.txt')
   fs.writeFileSync(src,'test')
   const id=shelf.add(src),plan=previewPair(shelf,id,dir)
   fs.renameSync(dir,dir+'-old')
   fs.mkdirSync(dir)
   shelf.pin(dir)
   assert.throws(()=>preparePair(shelf,plan,true))
   assert(!fs.existsSync(plan.to))
   assert.equal(fs.readFileSync(src,'utf8'),'test')
   console.log('PASS replaced and re-pinned destination invalidates confirmation')
   const main=fs.readFileSync('desktop/main.cjs','utf8')
   const worker=fs.readFileSync('desktop/worker.mjs','utf8')
   const vm=require('node:vm')
   const frame={detached:false},parent={isDestroyed:()=>false}
   let response=0,keepBoth=true,options
   const preview=()=>keepBoth?{keepBoth,plan:previewPair(shelf,id,dir)}:{from:src,to:plan.to}
   const handler=vm.runInNewContext("async(op,ids)=>{let picking,request;if(false){"+
     main.slice(main.indexOf(" }else if(op==='moveFile'"),main.indexOf(" }else if(op==='review')"))+
     "}return request}",{target:dir,core:{request:preview},event:{senderFrame:frame},parent,
     dialog:{showMessageBox:(_,value)=>{options=value;return {response}}}})
   await assert.rejects(handler('moveFile',[id,id]))
   assert.equal(await handler('moveFile',[id]),null)
   assert.equal(options.defaultId,0)
   assert.match(options.buttons[1],/保留原件/)
   response=1
   frame.detached=true
   assert.equal(await handler('moveFile',[id]),null)
   frame.detached=false
   keepBoth=false
   for(const op of ['moveFile','undoFile'])assert.equal((await handler(op,[id])).op,'relocate')
   keepBoth=true
   const request=await handler('moveFile',[id])
   assert.equal(request.op,'preparePair')
   const run=vm.runInNewContext("(expected)=>{let results,notice,flag;switch('preparePair'){"+
     worker.slice(worker.indexOf("    case 'preparePair':"),worker.indexOf("    case 'relocate':"))+
     "}return results}",{moves:{preview},dirOf:path.dirname,shelf,cancellation:()=>undefined,preparePair})
   assert.throws(()=>run({...request.expected,plan:{...request.expected.plan,stamp:'wrong'}}))
   assert(!fs.existsSync(plan.to))
   assert.equal(run(request.expected)[0].state,'done')
   assert.equal(fs.readFileSync(src,'utf8'),'test')
   assert.equal(fs.readFileSync(plan.to,'utf8'),'test')
   assert.throws(()=>run(request.expected))
   console.log('PASS main and worker preparation branches with simulated drive selection, cancel and stale frame')
 }finally{shelf.close()}
 const core=require('./desktop/bridge.cjs')(home)
 try{
   const list=async()=> (await core.request({op:'list'})).rows
   const active=(await list()).find(r=>r.keepBoth&&r.path.endsWith('changed.txt'))
   const proof={op:'verifyPair',ids:[active.id],token:active.batch}
   await assert.rejects(core.request({...proof,token:'another batch'}),/批次/)
   assert((await list()).find(r=>r.id===active.id).keepBoth)
   assert((await core.request(proof)).reviewed)
   assert(!(await core.request(proof)).reviewed)
   const rest=await list()
   assert(!rest.find(r=>r.id===active.id).keepBoth)
   const stale=rest.find(r=>r.keepBoth)
   await assert.rejects(core.request({op:'verifyPair',ids:[stale.id],token:stale.batch}))
   assert((await list()).find(r=>r.id===stale.id).keepBoth)
   console.log('PASS worker restarts with pending pair, rejects stale batch, clears one verified reminder only')
 }finally{await core.close()}
})()
