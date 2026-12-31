const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const home=fs.realpathSync.native(fs.mkdtempSync(path.join(require('os').tmpdir(),'pane-')))
const app='./desktop/'
const create=require(app+'bridge.cjs'),access=require(app+'access.cjs')
let core=create(home)
async function test(){
 const position=require(app+'position.cjs')
 const bounds={x:-1920,y:-1080,width:1920,height:1080}
 const work={...bounds,height:1032}
 const rect=position(work,false,true)
 const near=(x,y,asleep=true)=>position.nearDock({x,y},rect,bounds,asleep)
 assert(near(-960,-1));assert(near(-960,-50))
 assert(!near(-960,-25));assert(near(-960,-25,false))
 assert(!near(-960,0));assert(!near(-960,1,false))
 assert(!near(-1300,-2));assert(!near(-960,-62))
 const tiny={x:0,y:0,width:320,height:150}
 assert.deepEqual(position(tiny,false,true,true),tiny)
 assert(position.nearDock({x:160,y:149},tiny,tiny,true))
 assert(!position.nearDock({x:160,y:150},tiny,tiny,true))
 console.log('PASS screen edge, taskbar crossing, negative coordinates and adjacent displays')
 const {backdrop,shape}=require(app+'glass.cjs')
 const rects=shape(740,80)
 assert(rects.every(r=>r.x>=0&&r.x+r.width<=740&&r.y>=0&&r.y+r.height<=80))
 assert.equal(rects.reduce((sum,r)=>sum+r.height,0),80)
 let surface,top=0
 class Layer{
   constructor(){surface=this}
   setBounds(b){this.b=b}
   setShape(r){this.r=r}
   setIgnoreMouseEvents(flag){this.pass=flag}
   setBackgroundMaterial(m){this.mat=m}
   setOpacity(n){this.strength=n}
   showInactive(){this.visible=true}
   isVisible(){return this.visible}
   hide(){this.visible=false}
   isDestroyed(){return !!this.dead}
   destroy(){this.dead=true}
 }
 const owner={getBounds:()=>({x:-974,y:300,width:974,height:198}),moveTop(){top++},isVisible:()=>true,isMinimized:()=>false}
 const bg=backdrop(owner,Layer,true)
 const glass={width:740,height:80,blur:52}
 bg.update(glass)
 assert.deepEqual(surface.b,{x:-857,y:405,width:740,height:80})
 assert(surface.pass&&surface.visible&&surface.mat==='acrylic'&&surface.strength===.52)
 bg.update({...glass,blur:85});assert.equal(top,1);assert.equal(surface.strength,.85)
 bg.update({...glass,blur:0});assert(!surface.visible)
 bg.update({...glass,width:1100});assert(!surface.visible)
 bg.update(glass);bg.hide();assert(!surface.visible)
 bg.close();assert(surface.dead)
 console.log('PASS glass bounds, shape, click-through, opacity, hide and disposal')
 const oldDock={skin:'jade',dark:'jade',alpha:85,size:44,speed:110,inertia:35,auto:false,snap:true}
 const dock={...oldDock,skin:'pearl',speed:140,snap:false,auto:true}
 const base={schemaVersion:1,mode:'glass',delay:160}
 const raw=JSON.stringify({...base,dock})
 const preview=await core.request({op:'preview',raw})
 assert.deepEqual(preview.cfg.dock,dock)
 for(const invalid of [{size:61},{size:33},{alpha:101},{inertia:-1},{speed:115},{snap:'yes'},{auto:0},{skin:'bad'},{path:'private'}]){
   await assert.rejects(core.request({op:'preview',raw:JSON.stringify({...base,dock:{...dock,...invalid}})}),/Dock/)
 }
 const crystal={...dock,skin:'crystal',dark:'crystal',alpha:9,blur:31}
 const glassConfig=await core.request({op:'preview',raw:JSON.stringify({...base,dock:crystal})})
 assert.deepEqual(glassConfig.cfg.dock,crystal)
 for(const blur of [-1,101,'30',null])await assert.rejects(core.request({op:'preview',raw:JSON.stringify({...base,dock:{...crystal,blur}})}),/Dock/)
 const local={...oldDock,blur:0}
 const inherited={...dock,blur:0}
 assert.deepEqual((await core.request({op:'apply',raw,currentDock:local})).appliedDock,inherited)
 assert.equal((await core.request({op:'apply',raw,currentDock:inherited})).appliedDock,undefined)
 assert.deepEqual((await core.request({op:'restore',currentDock:inherited})).appliedDock,local)
 assert.deepEqual((await core.request({op:'apply',raw:JSON.stringify({...base,dock:crystal}),currentDock:local})).appliedDock,crystal)
 assert.deepEqual((await core.request({op:'restore',currentDock:crystal})).appliedDock,local)
 console.log('PASS legacy JSON inherits zero blur, repeat import preserves undo and explicit blur wins')
 const applied=await core.request({op:'apply',raw,currentDock:oldDock})
 assert.deepEqual(applied.appliedDock,dock)
 assert.equal(applied.hasBackup,true)
 assert.equal((await core.request({op:'list'})).appliedDock,undefined)
 assert.equal((await core.request({op:'apply',raw:JSON.stringify(base)})).appliedDock,undefined)
 const pin=path.join(home,'pinned')
 fs.mkdirSync(pin)
 await core.request({op:'pin',paths:[pin]})
 const undo=await core.request({op:'restore',currentDock:dock})
 assert.deepEqual(undo.appliedDock,oldDock)
 assert.deepEqual(undo.pins,[pin])
 await core.request({op:'unpin',target:pin})
 assert.deepEqual((await core.request({op:'restore',currentDock:oldDock})).appliedDock,dock)
 assert.deepEqual((await core.request({op:'list'})).pins,[])
 const withPins=await core.request({op:'apply',raw:JSON.stringify({...base,pins:[pin]})})
 assert.deepEqual(withPins.pins,[pin])
 assert.deepEqual((await core.request({op:'restore'})).pins,[])
 const later=path.join(home,'later'),earlier=path.join(home,'earlier')
 fs.mkdirSync(later);fs.mkdirSync(earlier)
 await core.request({op:'pin',paths:[earlier]})
 await core.request({op:'apply',raw:JSON.stringify({...base,pins:[pin,earlier]})})
 await core.request({op:'unpin',target:earlier})
 await core.request({op:'pin',paths:[later]})
 assert.deepEqual((await core.request({op:'restore'})).pins,[later])
 assert.deepEqual((await core.request({op:'restore'})).pins,[later,pin])
 fs.renameSync(pin,pin+'-previous')
 fs.mkdirSync(pin)
 await core.request({op:'pin',paths:[pin]})
 await assert.rejects(core.request({op:'restore'}),/重新固定/)
 assert.deepEqual((await core.request({op:'list'})).pins,[later,pin])
 for(const target of [later,pin])await core.request({op:'unpin',target})
 const {DatabaseSync}=require('node:sqlite')
 const legacyDb=new DatabaseSync(path.join(home,'shelf.db'))
 try{
   const snapshot=JSON.parse(legacyDb.prepare('SELECT body FROM prefs WHERE id=2').get().body)
   delete snapshot.afterPins
   legacyDb.prepare('UPDATE prefs SET body=? WHERE id=2').run(JSON.stringify(snapshot))
 }finally{legacyDb.close()}
 await assert.rejects(core.request({op:'restore'}),/旧版快照/)
 assert.deepEqual((await core.request({op:'list'})).pins,[])
 console.log('PASS undo and redo only imported pins, retain manual additions, removals and changed identity')
 const vm=require('node:vm')
 const src=fs.readFileSync(app+'control.js','utf8')
 const choose=src.slice(src.indexOf('function apply(only)'),src.indexOf("$('apply').onclick"))
 let body
 const incoming=JSON.stringify({...base,mode:'classic',delay:500,pins:[pin],dock})
 const apply=vm.runInNewContext(choose+';apply',{dirty:false,state:base,raw:incoming,preview:{cfg:{dock}},
   load:(op,r)=>{assert.equal(op,'import');body=JSON.parse(r)}})
 apply(true);assert.deepEqual(body,{...base,dock})
 apply(false);assert.deepEqual(body,JSON.parse(incoming))
 console.log('PASS selective preview, unrelated pin preservation, full import and undo')
 console.log('PASS Dock-only config, validation, legacy config, undo and redo')
 const files=['记事本.lnk','测试文件.txt','软件.exe'].map(f=>path.join(home,f))
 for(const f of files)fs.writeFileSync(f,'fixture')
 const {rows}=await core.request({op:'drop',paths:files})
 assert.deepEqual(rows.map(r=>r.path),files)
 await core.close()
 core=create(home)
 const calls=[]
 const run=(id,ok,locate=false)=>access({id,core,locate,confirm:async detail=>ok&&detail.includes('软件.exe'),shell:{
 readShortcutLink:f=>({target:files[2],args:'test'}),openPath:f=>{calls.push(f);return ''},showItemInFolder:f=>calls.push('定位'+f)}})
 await run(rows[0].id,false)
 assert.equal(calls.length,0)
 for(const r of rows)await run(r.id,true)
 await run(rows[1].id,true,true)
 assert.deepEqual(calls,[...files,'定位'+files[1]])
 fs.appendFileSync(files[0],'changed')
 await assert.rejects(run(rows[0].id,true),/变化/)
 await assert.rejects(run(-1,true),/失效/)
 await core.request({op:'remove',ids:[rows[2].id]})
 await assert.rejects(run(rows[2].id,true),/失效/)
 assert.equal(calls.length,4)
 const destination=path.join(home,'cancel-batch')
 fs.mkdirSync(destination)
 await core.request({op:'pin',paths:[destination]})
 const paths=['large.bin','second.txt','third.txt'].map((n,i)=>{
   const f=path.join(home,n);fs.writeFileSync(f,Buffer.alloc(i?32:16777216,i));return f
 })
 const idsToSend=(await core.request({op:'drop',paths})).added
 const frame={},key='test-job',seen=[]
 const job={frame,id:key,progress:p=>{
   seen.push(p.index)
   if(p.index===1)core.cancel(frame,key)
 }}
 const send=()=>core.request({op:'send',target:destination,ids:idsToSend},job)
 const first=send()
 assert(!core.cancel({},key))
 assert(!core.cancel(frame,'stale'))
 assert(core.cancel(frame,key))
 assert.equal((await first).results.length,0)
 const partial=await send()
 assert.deepEqual(seen,[1])
 assert.match(partial.notice,/剩余 2/)
 assert.equal(partial.results[0].state,'done')
 assert.deepEqual(fs.readdirSync(destination),['large.bin'])
 assert(!core.cancel(frame,key))
 const rest=await core.request({op:'send',target:destination,ids:idsToSend.slice(1)})
 assert.equal(rest.results.filter(r=>r.state==='done').length,2)
 assert.equal(fs.readdirSync(destination).length,3)
 const locateCopy=()=>core.request({op:'locateCopy',ids:[idsToSend[0]]})
 const delivered=await locateCopy()
 assert.equal(delivered,path.join(destination,'large.bin'))
 fs.renameSync(paths[0],paths[0]+'.moved')
 assert.equal(await locateCopy(),delivered)
 fs.renameSync(delivered,delivered+'.saved')
 fs.writeFileSync(delivered,'different')
 await assert.rejects(locateCopy(),/副本已移动/)
 await assert.rejects(core.request({op:'locateCopy',ids:[-1]}),/没有可核对/)
 console.log('PASS locate verified delivered copy after original moved; refuse replaced copy and unknown row')
 const verify=()=>core.request({op:'verify-pin',target:destination})
 assert(await verify())
 fs.renameSync(destination,destination+'-original')
 fs.mkdirSync(destination)
 await assert.rejects(verify(),/重新固定/)
 assert((await core.request({op:'list'})).disabled.includes(destination))
 assert.deepEqual(fs.readdirSync(destination),[])
 await core.request({op:'pin',paths:[destination]})
 assert(await verify())
 console.log('PASS replaced folder with identical path stays unavailable until explicitly pinned again')
 console.log('PASS stop before first or after current file, sender isolation, verified output and resume')
 const {Shelf}=await import('./shelf.mjs')
 const scratch=fs.mkdtempSync(path.join(home,'swap-'))
 const isolate=new Shelf(scratch)
 try{
   const src=path.join(scratch,'source.txt')
   fs.writeFileSync(src,'original')
   for(const swap of ['folder','part','source']){
     const dest=path.join(scratch,swap)
     fs.mkdirSync(dest)
     isolate.pin(dest)
     const id=isolate.add(src)
     let replaced
     const [result]=isolate.send(dest,[id],{throwIfAborted(){
       const part=fs.readdirSync(dest).find(f=>f.endsWith('.part'))
       assert(part)
       if(swap==='folder'){
         fs.renameSync(dest,dest+'-old')
         fs.mkdirSync(dest)
       }
       if(swap==='source')fs.writeFileSync(src,'changed')
       else{
         replaced=path.join(dest,part)
         if(swap==='part')fs.renameSync(replaced,replaced+'.saved')
         fs.writeFileSync(replaced,'other')
       }
     }})
     assert.equal(result.state,'failed',swap)
     assert.match(result.reason,/变化/)
     assert(!fs.existsSync(path.join(dest,'source.txt')))
     if(replaced)assert.equal(fs.readFileSync(replaced,'utf8'),'other')
     else assert.deepEqual(fs.readdirSync(dest),[])
     isolate.remove(id)
   }
   const rollbackId=isolate.add(src)
   fs.writeFileSync(src,'new content')
   const review=isolate.changed(rollbackId)
   isolate.db.exec("CREATE TRIGGER failRenew BEFORE INSERT ON items BEGIN SELECT RAISE(ABORT,'fixture'); END")
   assert.throws(()=>isolate.renew(review),/fixture/)
   assert.deepEqual(isolate.changed(rollbackId),review)
   console.log('PASS failed reference renewal rolls back the original row')
 }finally{isolate.close()}
 console.log('PASS target directory, staged file and source replacements before publication fail safely')
 const documentPath=path.join(scratch,'document.txt')
 fs.writeFileSync(documentPath,'first')
 const [previous]=(await core.request({op:'drop',paths:[documentPath]})).added
 fs.writeFileSync(documentPath,'second')
 const expected=await core.request({op:'changed',ids:[previous]})
 assert.equal(expected.oldBytes,5)
 assert.equal(expected.bytes,6)
 fs.writeFileSync(documentPath,'third edition')
 await assert.rejects(core.request({op:'renew',expected}),/再次变化/)
 const fresh=await core.request({op:'changed',ids:[previous]})
 const updated=await core.request({op:'renew',expected:fresh})
 const entry=updated.rows.find(r=>r.path===documentPath)
 assert.notEqual(entry.id,previous)
 assert.equal(entry.bytes,13)
 assert.equal(entry.availability,'可用')
 assert.deepEqual(updated.added,[])
 assert.deepEqual((await core.request({op:'send',target:destination,ids:[previous]})).results,[])
 assert.deepEqual(fs.readdirSync(destination),[])
 await assert.rejects(core.request({op:'changed',ids:[entry.id]}),/没有变化/)
 assert.equal(fs.readFileSync(documentPath,'utf8'),'third edition')
 console.log('PASS review changed file, reject stale confirmation and invalidate prior copy selection')
 const {plan}=await import('./desktop/conflicts.mjs')
 const folderA=path.join(scratch,'a'),folderB=path.join(scratch,'b')
 fs.mkdirSync(folderA);fs.mkdirSync(folderB)
 const repeated=[folderA,folderB].map((dir,i)=>{
   const f=path.join(dir,'same.txt')
   fs.writeFileSync(f,'x'.repeat(i+1))
   return f
 })
 const selectedRows=(await core.request({op:'drop',paths:repeated})).rows.filter(r=>repeated.includes(r.path))
 const previewNames=()=>plan({list:()=>selectedRows},destination,selectedRows.map(r=>r.id)).conflicts
 const fromBatch=previewNames()
 assert.equal(fromBatch.length,1)
 assert.equal(fromBatch[0].other.kind,undefined)
 assert.equal(fromBatch[0].other.bytes,1)
 assert.equal(fromBatch[0].current.bytes,2)
 const existingName=path.join(destination,'same.txt')
 fs.writeFileSync(existingName,'')
 assert.deepEqual(previewNames().map(r=>[r.other.kind,r.other.bytes]),[['文件',0],['文件',0]])
 fs.renameSync(existingName,existingName+'.saved')
 fs.mkdirSync(existingName)
 assert.equal(previewNames()[0].other.kind,'目录')
 assert.equal(previewNames()[0].other.bytes,null)
 console.log('PASS distinguish same-batch conflict, existing zero-byte target and directory')
 const numberedTarget=path.join(scratch,'numbered')
 fs.mkdirSync(numberedTarget)
 await core.request({op:'pin',paths:[numberedTarget]})
 const explicit=path.join(folderA,process.platform==='win32'?'SAME (2).txt':'same (2).txt')
 fs.writeFileSync(explicit,'third')
 fs.writeFileSync(path.join(numberedTarget,'same (3).txt'),'existing')
 const batchIds=(await core.request({op:'drop',paths:[...repeated,explicit]})).added
 const planNames=await core.request({op:'send',ids:batchIds,target:numberedTarget,interactive:true})
 assert.equal(planNames.prompt.conflicts.length,1)
 const copies=await core.request({op:'resolve',token:planNames.prompt.token,choice:'keep'})
 assert.deepEqual(copies.results.map(r=>path.basename(r.output)),['same.txt','same (4).txt',path.basename(explicit)])
 assert.deepEqual(copies.results.map(r=>fs.readFileSync(r.output,'utf8')),['x','xx','third'])
 assert.equal(fs.readFileSync(path.join(numberedTarget,'same (3).txt'),'utf8'),'existing')
 console.log('PASS numbered copies reserve later original names and respect pre-existing numbered targets')
 console.log('PASS: drop, persistence, cancel, shortcut, document, exe, locate, changed, invalid, removed')
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>core.close())
