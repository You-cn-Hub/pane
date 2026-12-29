const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const assert=require('node:assert/strict'),previous=require('./desktop/previous.cjs')
;(async()=>{
 const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'Pane 旧版 ')))
 const data=v=>path.join(root,v,'PaneData')
 for(const v of ['P2.9','P2.65','P2.71','P2.75','P2.68-source','P2.70']){
   const dir=data(v)
   fs.mkdirSync(path.join(dir,'p2-shelf'),{recursive:true})
   if(v!=='P2.70')fs.writeFileSync(path.join(dir,v==='P2.65'?'p2-shelf/shelf.db':'applications.db'),'fixture')
 }
 const before=await previous(data('P2.71'))
 assert.deepEqual(before.map(i=>i.name),['P2.65','P2.9'])
 assert.deepEqual(await previous(data('other')),[])
 assert.equal(fs.readFileSync(path.join(data('P2.9'),'applications.db'),'utf8'),'fixture')
 const current=data('P2.71'),old=data('P2.62')
 fs.mkdirSync(old,{recursive:true})
 const db=new (require('node:sqlite').DatabaseSync)(path.join(old,'applications.db'))
 db.exec("CREATE TABLE apps(id INTEGER PRIMARY KEY,source TEXT,name TEXT); INSERT INTO apps VALUES(1,'old','one')")
 db.close()
 const frame={},event={senderFrame:frame},mod={}
 let action
 const electron={app:{getPath:()=>current},ipcMain:{on(){},handle(k,fn){action=fn}},
   screen:{getDisplayMatching:()=>({workArea:{width:900,height:680,x:0,y:0}})},
   BrowserWindow:class{webContents={mainFrame:frame,setWindowOpenHandler(){},on(){}}
     on(){} once(){} loadFile(){} setMenu(){} }}
 require('node:vm').runInNewContext(fs.readFileSync('desktop/controller.cjs','utf8'),{
   module:mod,__dirname,require:key=>key==='electron'?electron:key.startsWith('./')?require('./desktop/'+key.slice(2)):require(key)})
 mod.exports({getBounds(){}}).open()
 assert((await action(event,'inspectUpgrade','repeat')).error)
 assert((await action(event,'inspectUpgrade','../P2.62')).error)
 assert((await action(event,'previousVersions')).versions.includes('P2.62'))
 fs.writeFileSync(path.join(current,'applications.db'),fs.readFileSync(path.join(old,'applications.db')))
 const first=await action(event,'inspectUpgrade','P2.62')
 assert(!first.error,first.error)
 assert.equal(first.apps.total,1)
 const db2=new (require('node:sqlite').DatabaseSync)(path.join(old,'applications.db'))
 db2.exec("INSERT INTO apps VALUES(2,'other','two')")
 db2.close()
 assert.equal((await action(event,'inspectUpgrade','repeat')).apps.total,2)
 console.log('PASS previous portable versions sorted, empty/current/newer excluded')
})()
