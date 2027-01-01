if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const sync=require('node:module').syncBuiltinESMExports
;(async()=>{
 const {Shelf}=await import('./shelf.mjs')
 const {preparePair,previewPair}=await import('./desktop/transfer.mjs')
 const root=fs.realpathSync.native(require('node:os').tmpdir())
 const target=path.join(root,'文件夹')
 fs.mkdirSync(target)
 let shelf=new Shelf(root)
 try{
   shelf.pin(target)
   shelf.db.exec('CREATE TABLE delivery_intent(item INTEGER PRIMARY KEY,stamp TEXT,destination TEXT,token TEXT)')
   for(const mode of ['partial','cleanup']){
     const src=path.join(root,mode+'.txt')
     fs.writeFileSync(src,'original')
     const id=shelf.add(src),plan=previewPair(shelf,id,target)
     let part
     const copy=fs.copyFileSync,unlink=fs.unlinkSync
     fs.copyFileSync=(from,to,flags)=>{
       part=to
       assert.equal(shelf.db.prepare('SELECT partName FROM items WHERE id=?').get(id).partName,path.basename(part))
       if(mode==='partial'){
         fs.writeFileSync(to,'partial',{flag:'wx'})
         throw Object.assign(Error('full'),{code:'ENOSPC'})
       }
       copy(from,to,flags)
     }
     fs.unlinkSync=file=>{if(file===part)throw Error('busy');unlink(file)}
     sync()
     try{assert.equal(preparePair(shelf,plan,true)[0].state,'sending')}
     finally{fs.copyFileSync=copy;fs.unlinkSync=unlink;sync()}
     shelf.close()
     shelf=new Shelf(root)
     const held=shelf.interrupted(id)
     assert.equal(held.action,'hold')
     assert.equal(held.part,part)
     assert.throws(()=>shelf.recover(held))
     assert.equal(fs.readFileSync(src,'utf8'),'original')
     assert.equal(fs.readFileSync(part,'utf8'),mode==='partial'?'partial':'original')
     // Simulate manual handling by the fixture owner only.
     fs.unlinkSync(part)
     const next=shelf.interrupted(id)
     assert.equal(next.action,mode==='partial'?'ready':'done')
     assert.throws(()=>shelf.recover(held))
     assert.equal(shelf.recover(next),next.action)
   }
   console.log('PASS exact interrupted part path, partial write and post-link cleanup failure, manual recheck')
 }finally{shelf.close()}
})()
