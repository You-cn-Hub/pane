if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const sync=require('node:module').syncBuiltinESMExports
;(async()=>{
 const {Shelf}=await import('./shelf.mjs')
 const root=fs.realpathSync.native(require('node:os').tmpdir())
 const target=path.join(root,'destination')
 fs.mkdirSync(target)
 const shelf=new Shelf(root)
 try{
   shelf.pin(target)
   shelf.db.exec('CREATE TABLE delivery_intent(item INTEGER PRIMARY KEY,stamp TEXT,destination TEXT,token TEXT)')
   for(const change of ['replace','edit','source','normal']){
     const file=path.join(root,change+'.txt'),copy=path.join(target,path.basename(file))
     fs.writeFileSync(file,'original')
     const id=shelf.add(file)
     shelf.db.prepare('INSERT INTO delivery_intent SELECT i.id,i.stamp,p.path,p.token FROM items i,pins p WHERE i.id=?').run(id)
     const publish=fs.linkSync
     fs.linkSync=(tmp,out)=>{
       publish(tmp,out)
       if(change==='replace'){
         fs.renameSync(out,out+'.saved')
         fs.writeFileSync(out,'original')
       }
       if(change==='edit')fs.appendFileSync(out,'!')
       if(change==='source')fs.appendFileSync(file,'!')
     }
     sync()
     let result
     try{[result]=shelf.send(target,[id],undefined,true)}
     finally{fs.linkSync=publish;sync()}
     assert.equal(result.state,change==='normal'?'done':'sending')
     assert.equal(fs.readFileSync(file,'utf8'),change==='source'?'original!':'original')
     assert.equal(fs.readFileSync(copy,'utf8'),change==='edit'?'original!':'original')
     if(change!=='normal'){
       assert.equal(shelf.interrupted(id).action,'hold')
       assert.throws(()=>shelf.locateCopy(id))
       assert.deepEqual(shelf.send(target,[id]),[])
     }
   }
   console.log('PASS post-publication replacement, edit and source drift hold both files for review')
 }finally{shelf.close()}
})()
