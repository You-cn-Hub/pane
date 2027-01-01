if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const windows=require('./desktop/windows.cjs')
const {library}=require('./desktop/launcher.cjs')
const search=require('./desktop/search.js')
const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'Pane Catalog '))
const id='OpenAI.ChatGPT_abcdefghijklm!App'
const json=JSON.stringify([{Name:'ChatGPT',AppID:id},{Name:'重复',AppID:id.toUpperCase()},
 {Name:'桌面应用',AppID:'C:/test.exe'},{Name:'无效',AppID:id+' /?'},
 {Name:'应用二',AppID:id+'2'},null])
async function run(){
 const systems=await windows.catalog('shell',()=>assert.fail('无需查询应用列表'))
 assert.deepEqual(systems.map(r=>r.name),['此电脑','回收站'])
 if(process.platform==='win32'&&fs.existsSync(path.join(__dirname,'desktop','IconReader.exe'))){
   const png=await require('./desktop/icons.cjs').resolve(systems[0],{})
   assert.match(png,/^data:image\/png;base64,iVBOR/)
   console.log('PASS native Windows Shell computer icon')
   if(process.env.PANE_TEST_OPEN_SHELL==='1'){
     for(const row of systems)await windows.open(row)
     console.log('PASS real Windows Shell invocation for both namespace folders')
   }
 }
 const store=await windows.catalog('store',(file,args,opts,done)=>{
   assert.match(file,/powershell\.exe$/i)
   assert(args.includes('-NoProfile')&&args.includes('-NonInteractive'))
   assert.match(args.at(-1),/Get-StartApps/)
   assert.equal(opts.shell,false)
   done(null,'\uFEFF'+json)
 })
 assert.deepEqual(store.map(r=>r.name),['ChatGPT','应用二'])
 assert.equal(store[0].source,'shell:AppsFolder\\'+id)
 assert.deepEqual(windows.parseStartApps('[]'),[])
 await assert.rejects(windows.catalog('store',(f,a,o,cb)=>cb(Error())),/无法读取/)
 console.log('PASS Windows catalog, UTF-8, AUMID dedup, desktop filtering, empty and failed discovery')
 for(const row of [...systems,...store]){
   await windows.open(row,(file,args,opts,done)=>{
     assert.match(file,/IconReader\.exe$/)
     assert.deepEqual(args,['--open-item',row.source])
     assert.equal(opts.shell,false)
     done(null)
   })
 }
 for(const source of ['shell:Desktop','https://example.com',store[0].source+'\\x',store[0].source+'&bad',store[0].source+'\n',systems[0].source]){
   await assert.rejects(windows.open({kind:'store',source},()=>assert.fail('未验证的入口')),/无效/)
 }
 await assert.rejects(windows.open(systems[0],(f,a,o,cb)=>cb(Error())),/无法打开/)
 console.log('PASS explicit Shell allowlist, isolated argument, malformed identifiers and launch failure')
 const db=new DatabaseSync(path.join(home,'applications.db'))
 db.exec("CREATE TABLE apps(id INTEGER PRIMARY KEY AUTOINCREMENT,source TEXT UNIQUE COLLATE NOCASE,name TEXT,exe TEXT,args TEXT,cwd TEXT); INSERT INTO apps(source,name,exe) VALUES('a.LNK','甲','a.exe'),('B.EXE','乙','B.EXE')")
 db.close()
 let apps=library(home,{readShortcutLink:()=>assert.fail('不应解析非快捷方式')})
 assert.deepEqual([apps.get(1).kind,apps.get(2).kind],['lnk','exe'])
 apps.remove(1);apps.remove(2)
 const group=apps.saveGroup(0,'工作',[]),other=apps.saveGroup(0,'常用',[])
 const src=fs.readFileSync('./desktop/main.cjs','utf8').replace(/\r\n/g,'\n')
 const opened=[]
 const handle=vm.runInNewContext(src.slice(src.indexOf('let pendingScan'),src.indexOf('\n}\n',src.indexOf('async function handle('))+2)+';handle',{
   get apps(){return apps},picking:false,win:{webContents:{mainFrame:1}},core:{busy:()=>false,request:()=>({})},
   require:f=>{assert.equal(f,'./windows.cjs');return {open:r=>opened.push(r.source)}}
 })
 const call=(op,data)=>handle({senderFrame:1},{op,...data})
 const preview=await call('catalog',{kind:'shell'})
 await assert.rejects(call('commitScan',{token:0,ids:[0],groupId:group}),/过期/)
 await call('commitScan',{token:preview.token,ids:[0,1],groupId:group})
 assert.throws(()=>apps.commit([store[0],{kind:'shell',source:'shell:Desktop'}],[0,1],group),/无效/)
 assert.equal(apps.list().length,2)
 apps.commit(store,[0],group)
 apps.commit([...systems,...store],[0,2,2],other)
 const rows=apps.list()
 assert.equal(rows.length,3)
 assert(rows.every(r=>r.exe===null))
 assert.deepEqual(apps.groups().map(g=>g.ids.length),[3,2])
 assert.deepEqual(await apps.audit(),[])
 const entry=search.filter(rows,'chatgpt')[0]
 assert.equal(entry.kind,'store')
 assert.equal(search.filter(rows,'abcdefghijklm')[0].id,entry.id)
 assert.equal(search.details([entry,{...rows.find(r=>r.kind==='shell'),name:'ChatGPT'}]).size,2)
 console.log('PASS legacy EXE/LNK migration, native group overlap, rollback, search, stale preview and audit')
 await call('renameEntry',{ids:[entry.id],title:'我的助手'})
 apps.setIcon(entry.id,'manual')
 apps.toggle(entry.id)
 apps.commit(store,[0],0)
 apps.close()
 apps=library(home,{})
 assert.equal(apps.get(entry.id).name,'我的助手')
 assert.equal(apps.get(entry.id).favorite,1)
 assert.equal(await require('./desktop/icons.cjs').resolve(apps.get(entry.id),{}),'manual')
 assert.deepEqual(apps.groups().map(g=>g.ids.length),[3,2])
 for(const r of rows)await call('launchApp',{ids:[r.id]})
 assert.deepEqual(opened,rows.map(r=>r.source))
 await call('removeApp',{ids:[entry.id]})
 assert.equal(apps.list().length,2)
 assert.deepEqual(apps.groups().map(g=>g.ids.length),[2,1])
 assert.equal(opened.length,3)
 apps.close()
 console.log('PASS IPC single launch and remove Pane entry only')
 console.log('PASS rename, custom icon, favorite, repeated import and restart')
}
run().catch(e=>{console.error(e);process.exitCode=1})
