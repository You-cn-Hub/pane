if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const mock={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
;(async()=>{
 const home=fs.realpathSync.native(require('node:os').tmpdir())
 const root=path.join(home,'synthetic')
 fs.mkdirSync(root)
 fs.writeFileSync(path.join(root,'one.md'),'命中')
 fs.writeFileSync(path.join(root,'two.md'),'different')
 const vault=require('./desktop/vault.cjs')
 const mainVault=vault(),child={vault:vault()}
 const disk=require('./desktop/note-index.cjs').store(home,mock)
 for(const v of [mainVault,child.vault]){
   await v.scan(root)
   await v.build(disk,()=>true)
   assert.equal((await v.search('命中')).excluded,1)
 }
 const main=fs.readFileSync('desktop/main.cjs','utf8')
 const sender=new EventEmitter(),frame={detached:false}
 const events=[]
 const handler=require('node:vm').runInNewContext("async (child,dialog)=>{let indexing=false,op='clearIndex';if(false){"+
   main.slice(main.indexOf(" }else if(op==='buildIndex'"),main.indexOf(" }else if(op==='searchNotes'"))+"}}",{
     require:n=>n==='electron'?{safeStorage:mock}:require('./desktop/'+n),
     mainVault,parent:{isDestroyed:()=>false},event:{sender,senderFrame:frame},app:{getPath:()=>home},
     notify:(name,data,except)=>events.push([name,Object.keys(data),data.indexCleared,except===sender]),
     floats:{entries:()=>[child,{key:'apps'}]}
   })
 const cancel={showMessageBox:()=>({response:0})}
 const yes={showMessageBox:()=>({response:1})}
 assert((await handler(child,cancel)).canceled)
 assert.equal((await mainVault.search('命中')).reused,1)
 assert.equal(events.length,0)
 const inFlight=mainVault.search('命中')
 assert((await handler(child,yes)).cleared)
 assert((await inFlight).canceled)
 assert.deepEqual(events,[['peer-state',['indexCleared'],true,true]])
 for(const v of [mainVault,child.vault]){
   const result=await v.search('命中')
   assert.equal(result.indexed,0)
   assert.equal(result.reused,0)
   assert.equal(result.matches.length,1)
 }
 assert.equal(disk.load().size,0)
 await mainVault.build(disk,()=>true)
 const stale=await handler(null,{showMessageBox(){sender.emit('did-start-navigation');return {response:1}}})
 assert(stale.canceled)
 assert.equal(events.length,1)
 assert.equal(disk.load().size,2)
 assert.equal(sender.eventNames().length,0)
 fs.renameSync(root,root+'-retired')
 const empty={key:'files'}
 assert((await handler(empty,cancel)).canceled)
 assert.equal(disk.load().size,2)
 assert((await handler(empty,yes)).cleared)
 assert.equal(disk.load().size,0)
 await assert.rejects(empty.vault.refresh(),/请先选择/)
 assert.equal(fs.readFileSync(path.join(root+'-retired','one.md'),'utf8'),'命中')
 console.log('PASS unselected file window can clear after vault moves without granting directory access')
 console.log('PASS window-wide clear, cancel active search, keep filename access, refuse stale confirmation')
})()
