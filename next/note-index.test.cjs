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
 assert.deepEqual(await first.build(disk,yes),{indexed:count-2,reused:0,skipped:2})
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
 const now=Date.now()
 assert.equal((await second.build(disk,yes)).reused,count-2)
 console.log('PASS opt-in encrypted-store interface, bounds, restart reuse',count,elapsed,Date.now()-now,original.length)
 const result=await second.search('关键字')
 assert.equal(result.matches.length,1)
 assert.equal(result.excluded,count-3)
 assert.equal((await second.search('😀')).matches.length,1)
 fs.writeFileSync(note(2),'关键字!')
 assert.equal((await second.search('关键字')).matches.length,2)
 fs.unlinkSync(note(count-1))
 await second.refresh()
 const pending=second.build({...disk,load(){setImmediate(()=>second.cancel());return disk.load()}},yes)
 assert((await pending).canceled)
 assert.deepEqual(fs.readFileSync(file),original)
 await assert.rejects(second.build({...disk,save(){throw Error('full')}},yes))
 assert.deepEqual(fs.readFileSync(file),original)
 assert.deepEqual(await second.build(disk,yes),{indexed:count-3,reused:count-4,skipped:2})
 assert.equal(disk.load().size,count-3)
 assert.equal((await second.search('关键字')).matches.length,1)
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
})()
