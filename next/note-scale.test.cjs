if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
;(async()=>{
 const home=fs.realpathSync.native(require('node:os').tmpdir()),root=path.join(home,'synthetic')
 const disk=require('./desktop/note-index.cjs').store(home,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()})
 const vault=require('./desktop/vault.cjs')()
 fs.mkdirSync(root)
 for(let i=0;i<5000;i++)fs.writeFileSync(path.join(root,i+'.md'),'合成正文'.repeat(800)+(i===4999?' 特殊查询':''))
 const data=await vault.scan(root)
 assert.equal(data.rows.length,5000)
 assert.equal((await vault.build(disk,()=>true)).indexed,5000)
 const times=[]
 for(let i=0;i<3;i++){
   vault.cancel(true)
   const start=performance.now()
   const found=await vault.search('特殊查询')
   times.push(Math.round(performance.now()-start))
   assert.equal(found.matches.length,1)
   assert.equal(found.excluded,4999)
   assert.equal(found.skipped,0)
   assert.equal(vault.resolve(found.matches[0]),path.join(root,'4999.md'))
 }
 console.log('PASS 5000 synthetic notes, 4999 excluded, cold body query ms',times)
})()
