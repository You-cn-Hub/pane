if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {store}=require('./desktop/note-index.cjs')
const codec={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
;(async()=>{
 const home=fs.realpathSync.native(require('node:os').tmpdir())
 const file=path.join(home,'note-index-v1.bin'),root=path.join(home,'库')
 fs.mkdirSync(root)
 fs.writeFileSync(path.join(root,'a.md'),'版本一')
 const a=require('./desktop/vault.cjs')(),b=require('./desktop/vault.cjs')()
 const disk=store(home,codec)
 await a.scan(root)
 await b.scan(root)
 const yes=()=>true
 await a.build(disk,yes)
 const replace=async()=>{
   fs.writeFileSync(path.join(root,'b.md'),'新内容')
   await b.build(store(home,codec),yes)
   return true
 }
 await assert.rejects(a.build(disk,replace),/索引已变化/)
 assert.equal(disk.load().size,2)
 const before=fs.readFileSync(file)
 fs.writeFileSync(path.join(root,'c.md'),'触发加密写入')
 const late=store(home,{...codec,encryptString(s){
   fs.renameSync(file,file+'.old')
   fs.writeFileSync(file,before)
   return codec.encryptString(s)
 }})
 await assert.rejects(a.build(late,yes),/索引已变化/)
 assert.deepEqual(fs.readFileSync(file),before)
 assert.equal(fs.readdirSync(home).filter(n=>n.startsWith('note-index-v1.bin.')).length,1)
 const old=disk.snapshot()
 disk.clear()
 await assert.rejects(a.build(disk,async()=>{fs.writeFileSync(file,before);return true}),/索引已变化/)
 assert.throws(()=>disk.clear(old),/索引已变化/)
 assert.deepEqual(fs.readFileSync(file),before)
 console.log('PASS stale index consent, concurrent creation, replacement before publish, clear and staging cleanup')
})()
