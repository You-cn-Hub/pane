if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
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
 const snapshot=fs.readFileSync(path.join(old,'applications.db'))
 const result=await action(event,'previousVersions')
 assert(result.versions.includes('P2.62'))
 assert.deepEqual(result.summaries.find(v=>v.name==='P2.62'),{name:'P2.62',apps:1,groups:0,bookmarks:0,pins:0,items:0})
 assert(result.summaries.find(v=>v.name==='P2.65').unavailable)
 assert(!JSON.stringify(result).includes(root))
 assert.deepEqual(fs.readFileSync(path.join(old,'applications.db')),snapshot)
 console.log('PASS read-only version counts, bad database isolation and no returned paths')
 fs.writeFileSync(path.join(current,'applications.db'),fs.readFileSync(path.join(old,'applications.db')))
 const first=await action(event,'inspectUpgrade','P2.62')
 assert(!first.error,first.error)
 assert.equal(first.apps.total,1)
 const db2=new (require('node:sqlite').DatabaseSync)(path.join(old,'applications.db'))
 db2.exec("INSERT INTO apps VALUES(2,'other','two')")
 db2.close()
 assert.equal((await action(event,'inspectUpgrade','repeat')).apps.total,2)
 const {DatabaseSync}=require('node:sqlite')
 const settings=new DatabaseSync(path.join(old,'applications.db'))
 settings.exec('CREATE TABLE sidebar(id INTEGER PRIMARY KEY,settings TEXT)')
 settings.prepare('INSERT INTO sidebar VALUES(1,?)').run(JSON.stringify({size:48,snap:true,auto:false,display:999,secret:'fixture-secret'}))
 settings.close()
 fs.mkdirSync(path.join(old,'p2-shelf'))
 const shelf=new DatabaseSync(path.join(old,'p2-shelf','shelf.db'))
 shelf.exec('CREATE TABLE items(path TEXT,state TEXT);CREATE TABLE prefs(id INTEGER PRIMARY KEY,body TEXT)')
 shelf.prepare('INSERT INTO prefs VALUES(1,?)').run(JSON.stringify({schemaVersion:1,delay:500,other:'fixture-secret'}))
 shelf.close()
 const options=await action(event,'inspectUpgrade','repeat')
 assert.deepEqual(options.paneOptions,{edge:{size:48,snap:true,auto:false},delay:500})
 assert(!JSON.stringify(options).includes('fixture-secret'))
 console.log('PASS only permitted old sidebar options and drag delay reach preview')
 const sample={skin:'crystal',dark:'crystal',alpha:38,blur:0,size:50,speed:120,inertia:40,auto:true,snap:true}
 const changeStyle=dock=>{
   const s=new DatabaseSync(path.join(old,'p2-shelf','shelf.db'))
   s.prepare('INSERT OR REPLACE INTO prefs VALUES(3,?)').run(JSON.stringify({type:'dock',schemaVersion:1,dock}))
   s.close()
 }
 changeStyle(sample)
 assert.deepEqual((await action(event,'inspectUpgrade','repeat')).paneOptions.dock,sample)
 assert.equal((await action(event,'previousVersions')).summaries.find(v=>v.name==='P2.62').dock,true)
 changeStyle({...sample,token:'fixture-secret'})
 const invalid=await action(event,'inspectUpgrade','repeat')
 assert.equal(invalid.paneOptions.dock,undefined)
 assert(!JSON.stringify(invalid).includes('fixture-secret'))
 console.log('PASS Dock migration whitelist and malformed snapshot isolation')
 const ui=fs.readFileSync('desktop/control.js','utf8')
 const nodes={findPrevious:{},previousList:{replaceChildren(...items){this.items=items;this.length=items.length}},previousRow:{}}
 const fixture={versions:['P2.67','P2.65','P2.62'],summaries:[{name:'P2.67',apps:0,groups:0,items:0,pins:0},...result.summaries]}
 require('node:vm').runInNewContext(ui.slice(ui.indexOf("$('findPrevious').onclick"),ui.indexOf("$('inspectPrevious').onclick")),{
   $:id=>nodes[id],waiting:false,send:async()=>fixture,status(){},Option:class{constructor(label,value){this.label=label;this.value=value}}
 })
 await nodes.findPrevious.onclick()
 assert.equal(nodes.previousList.value,'P2.62')
 assert.match(nodes.previousList.items[0].label,/空库/)
 assert.match(nodes.previousList.items[1].label,/无法统计/)
 assert.match(nodes.previousList.items[2].label,/1 应用/)
 const stage='Pane-P2.120-12345678-1234-4abc-a123-123456789abc'
 const installed=['0.2.148-preview.10','0.2.148-preview.2','0.2.97-preview.11']
 for(const name of [...installed,'0.2.149-preview.1','0.2.149-preview.2','0.2.150-preview.1','0.2.148-preview.3-copy',stage,'Pane-P2.149-untrusted']){
   fs.mkdirSync(data(name),{recursive:true})
   fs.copyFileSync(path.join(old,'applications.db'),path.join(data(name),'applications.db'))
 }
 assert.deepEqual((await previous(data('0.2.149-preview.1'))).map(x=>x.name),installed)
 assert.deepEqual((await previous(data('0.2.149-preview.2'))).map(x=>x.name),['0.2.149-preview.1',...installed])
 assert.equal((await previous(data('P2.149')))[0].name,stage)
 assert.equal((await previous(data(stage)))[0].name,'P2.75')
 assert.deepEqual(await previous(data('0.2.149-preview.1-source')),[])
 const samples=await previous(data('0.2.149-preview.1'))
 const summaries=await require('./desktop/upgrade.cjs').summaries(samples)
 assert.equal(summaries[0].apps,2)
 console.log('PASS installed profiles, numeric preview builds, staged portable names and channel separation')
 console.log('PASS prefer populated older version over newer empty and unsupported data')
 console.log('PASS previous portable versions sorted, empty/current/newer excluded')
})()
