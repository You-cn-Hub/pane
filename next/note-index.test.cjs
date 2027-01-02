if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {store,summarize,possible}=require('./desktop/note-index.cjs')
const vault=require('./desktop/vault.cjs')
const codec={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
const yes=()=>true
;(async()=>{
 const home=fs.realpathSync.native(require('node:os').tmpdir()),root=path.join(home,'库')
 fs.mkdirSync(root)
 const disk=store(home,codec),file=path.join(home,'note-index-v1.bin')
 for(const text of ['甲乙丙😀foo','e\u0301测验','ABC你好']){
   for(let i=0;i<text.length;i++)for(let j=i+1;j<=text.length;j++)assert(possible(summarize(text),text.slice(i,j)))
 }
 const note=i=>path.join(root,i+'.md')
 const large=path.join(root,'cancel.md')
 fs.writeFileSync(large,'a'.repeat(1048576))
 const probe=vault(),nativeOpen=fs.promises.open
 await probe.scan(root)
 try{
   for(const start of [()=>probe.search('aaa'),()=>probe.build(disk,yes)]){
     let reads=0,bytes=0,handle
     fs.promises.open=async(...args)=>{
       handle=await nativeOpen(...args)
       const read=handle.read.bind(handle)
       handle.read=async(...params)=>{
         const part=await read(...params)
         reads++
         bytes+=part.bytesRead
         probe.cancel(true)
         return part
       }
       return handle
     }
     assert((await start()).canceled)
     assert.equal(reads,1)
     assert.equal(bytes,65536)
     assert.equal(handle.fd,-1)
     assert(!fs.existsSync(file))
   }
 }finally{fs.promises.open=nativeOpen;fs.unlinkSync(large)}
 console.log('PASS search and build cancel after first 64 KiB with closed handle and no index')
 const count=Number(process.env.PANE_INDEX_SCALE||120)
 for(let i=0;i<count;i++)fs.writeFileSync(note(i),'示例文档 '+i+' '+('正文 abc '.repeat(800)))
 fs.writeFileSync(note(count-1),'唯一关键字😀')
 fs.writeFileSync(note(0),Buffer.alloc(1048577))
 fs.writeFileSync(note(1),Buffer.from([255]))
 fs.writeFileSync(path.join(root,'ignored.txt'),'关键字')
 const first=vault()
 await first.scan(root)
 assert((await first.build(disk,()=>false)).canceled)
 assert(!fs.existsSync(file))
 await assert.rejects(first.build(store(home,{isEncryptionAvailable:()=>false}),yes))
 const start=Date.now()
 const {listing,...initial}=await first.build(disk,yes)
 assert.equal(listing.rows.length,count)
 assert.deepEqual(initial,{indexed:count-2,reused:0,skipped:2})
 const elapsed=Date.now()-start
 const original=fs.readFileSync(file)
 assert(original.length<=24*1024*1024)
 assert(!original.includes('唯一关键字'))
 const second=vault()
 await second.scan(root)
 const held={...disk,load(){second.pause(true);return disk.load()}}
 for(const cancel of [true,false]){
   const task=second.build(held,yes)
   for(let i=0;i<100&&!second.progress().active;i++)await new Promise(resolve=>setTimeout(resolve,5))
   assert.deepEqual(second.progress(),{active:true,paused:true,done:0,total:count})
   await assert.rejects(second.build(disk,yes))
   await assert.rejects(second.search('关键字'))
   if(cancel){
     second.cancel()
     assert((await task).canceled)
     assert.deepEqual(fs.readFileSync(file),original)
   }else{
     second.pause(false)
     assert.equal((await task).reused,count-2)
   }
   assert.deepEqual(second.progress(),{active:false})
 }
 const stat=fs.promises.lstat
 let late=false
 try{
   fs.promises.lstat=async(...args)=>{
     if(args[0]===root&&second.progress().done===count&&!late){late=true;second.pause(true)}
     return stat(...args)
   }
   const task=second.build(disk,yes)
   for(let i=0;i<1000&&!late;i++)await new Promise(resolve=>setTimeout(resolve,10))
   assert.equal(second.progress().paused,true)
   second.cancel()
   assert((await task).canceled)
 }finally{fs.promises.lstat=stat}
 console.log('PASS bounded progress, concurrent job guard, cancel while paused and resume')
 const stable=disk.snapshot()
 assert.equal((await second.build({...disk,save(){throw Error('unexpected write')}},yes)).reused,count-2)
 assert.equal(disk.snapshot(),stable)
 let checks=0
 await assert.rejects(second.build({...disk,snapshot:()=>++checks===1?stable:'changed'},yes),/索引已变化/)
 console.log('PASS unchanged rebuild skips encryption and replacement but still checks disk generation')
 const now=Date.now()
 assert.equal((await second.build(disk,yes)).reused,count-2)
 console.log('PASS opt-in encrypted-store interface, bounds, restart reuse',count,elapsed,Date.now()-now,original.length)
 let outstanding=0,peak=0,opened=0
 const open=fs.promises.open
 fs.promises.open=async(...args)=>{opened++;return open(...args)}
 fs.promises.lstat=async(...args)=>{
   outstanding++
   peak=Math.max(peak,outstanding)
   try{return await stat(...args)}finally{outstanding--}
 }
 let result
 try{
   const interrupted=second.search('关键字')
   second.cancel(true)
   assert((await interrupted).canceled)
   assert.equal(opened,0)
   result=await second.search('关键字')
   assert(peak>1&&peak<=8)
   assert.equal(opened,2) // one hit plus the invalid UTF-8 fallback, never the oversized file
 }finally{fs.promises.lstat=stat;fs.promises.open=open}
 console.log('PASS bounded parallel metadata, canceled batch and candidate-only body reads')
 assert.equal(result.matches.length,1)
 assert.equal(result.excluded,count-3)
 assert.equal((await second.search('😀')).matches.length,1)
 fs.writeFileSync(note(2),'关键字!')
 assert.equal((await second.search('关键字')).matches.length,2)
 fs.unlinkSync(note(count-1))
 const oldId=result.matches[0]
 const added=path.join(root,'新增.md')
 fs.writeFileSync(added,'recent')
 const pending=second.build({...disk,load(){setImmediate(()=>second.cancel());return disk.load()}},yes)
 assert((await pending).canceled)
 assert.deepEqual(fs.readFileSync(file),original)
 await assert.rejects(second.build({...disk,save(){throw Error('full')}},yes))
 assert.deepEqual(fs.readFileSync(file),original)
 assert.equal(second.resolve(oldId),note(count-1))
 const {listing:updated,...stats}=await second.build(disk,yes)
 assert.deepEqual(stats,{indexed:count-2,reused:count-4,skipped:2})
 assert.equal(disk.load().size,count-2)
 assert.throws(()=>second.resolve(oldId))
 assert(updated.rows.some(r=>r.name==='新增.md'))
 assert(!updated.rows.some(r=>r.name===path.basename(note(count-1))))
 assert.equal((await second.search('recent')).matches.length,1)
 console.log('PASS atomic listing and index refresh, addition, removal and old-ID invalidation')
 assert.equal((await second.search('关键字')).matches.length,1)
 const pair=Buffer.alloc(4160)
 for(const invalid of ['!!!',pair.toString('base64'),pair.subarray(0,2080).toString('base64')+'?']){
   const bytes=Buffer.from('PaneNoteIndex-v1\0'+invalid)
   fs.writeFileSync(file,bytes)
   await assert.rejects(second.build(disk,yes),/校验旧索引/)
   assert.deepEqual(fs.readFileSync(file),bytes)
 }
 console.log('PASS malformed payload, trailing garbage and duplicate index keys preserved for explicit clear')
 fs.writeFileSync(file,Buffer.from('PaneNoteIndex-v1\0broken'))
 await assert.rejects(second.build(disk,yes))
 second.clear(disk)
 assert(!fs.existsSync(file))
 assert.equal((await second.search('关键字')).excluded,0)
 fs.writeFileSync(file,'unrelated')
 assert.throws(()=>second.clear(disk))
 await assert.rejects(second.build(disk,yes))
 assert.equal(fs.readFileSync(file,'utf8'),'unrelated')
 console.log('PASS Chinese source verification, edit, deletion, cancel, write failure, corrupt cache, clear')
})().then(async()=>{
 const root=fs.realpathSync.native(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'bulk-')))
 const body=Buffer.alloc(1048576,97)
 body.write('窗')
 for(let i=0;i<34;i++)fs.writeFileSync(path.join(root,i+'.md'),body)
 const scoped=vault()
 await scoped.scan(root)
 const disk=store(root,codec)
 assert.equal((await scoped.search('窗')).matches.length,32)
 assert.equal((await scoped.build(disk,yes)).indexed,34)
 const all=await scoped.search('窗')
 assert.equal(all.matches.length,34)
 assert.equal(all.skipped,0)
 assert.equal((await scoped.search('窗')).reused,32)
 scoped.clear(disk)
 assert.equal((await scoped.search('窗')).matches.length,32)
 console.log('PASS 34 MiB Chinese single-character coverage and 32 MiB source cache limit')
})
.then(async()=>{
 const raceDir=fs.realpathSync.native(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'batch-')))
 const files=['a.md','b.md'].map(name=>path.join(raceDir,name))
 for(const file of files)fs.writeFileSync(file,'旧内容')
 const scoped=vault(),disk=store(raceDir,codec)
 await scoped.scan(raceDir)
 await scoped.build(disk,yes)
 assert.equal((await scoped.search('旧内容')).matches.length,2)
 const real=fs.promises.realpath
 let checks=0
 try{
   fs.promises.realpath=async(...args)=>{
     if(args[0]===raceDir&&++checks===3){
       fs.unlinkSync(files[0])
       fs.writeFileSync(files[1],'已经修改')
     }
     return real(...args)
   }
   const result=await scoped.search('旧内容')
   assert(checks>=3)
   assert.equal(result.matches.length,0)
   assert.equal(result.reused,0)
 }finally{fs.promises.realpath=real}
 assert.equal((await scoped.search('已经修改')).matches.length,1)
 console.log('PASS batch-time deletion and edit cannot return stale cached matches')
})
