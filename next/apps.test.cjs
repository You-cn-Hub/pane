if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {library,scan,launch}=require('./desktop/launcher.cjs')
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'Pane Test '))
const windows=process.platform==='win32'
const exe=windows?process.execPath:'C:/node.exe'
async function run(){
 if(!windows){
   process.chdir(root)
   fs.mkdirSync('C:')
   fs.symlinkSync(process.execPath,exe)
 }
 {
   const {createExtractor,resolve,EXE_ICON,iconMode}=require('./desktop/icons.cjs')
   const iconFile=path.join(windows?root:'C:/','fixture.png')
   fs.writeFileSync(iconFile,'fake')
   let target=exe.toUpperCase()
   const image={isEmpty:()=>false,resize:()=>image,toDataURL:()=>'fixture'}
   const adapters={shell:{readShortcutLink:()=>({target,icon:iconFile})},nativeImage:{createFromBuffer:()=>image}}
   const item={source:'x.lnk',exe:exe}
   assert.equal(await resolve(item,adapters),'fixture')
   let calls=0
   const direct={...adapters,shell:{readShortcutLink(){calls++;return {target,icon:iconFile}}}}
   const preferred=await resolve({...item,customIcon:EXE_ICON},direct)
   assert.equal(calls,0)
   assert.notEqual(preferred,'fixture')
   assert.notEqual(preferred,EXE_ICON)
   assert.match(iconMode(EXE_ICON),/EXE/)
   assert.equal(iconMode(null),'自动提取')
   console.log('PASS per-app EXE icon preference bypasses shortcut icon')
   target=path.join(root,'another.exe')
   assert.notEqual(await resolve(item,adapters),'fixture')
   assert.equal(await resolve({...item,customIcon:'manual'},adapters),'manual')
   console.log('PASS shortcut target change, case folding and custom icon priority')
   let active=0,peak=0,total=0
   const extract=createExtractor((file,args,opts,done)=>({stdin:{on(){},end(input){
     const count=input.trim().split('\n').length
     total+=count;peak=Math.max(peak,++active)
     setTimeout(()=>{active--;done(null,'iVBORok\r\n'.repeat(count))},5)
   }}}))
   const first=extract('A.exe')
   assert.equal(first,extract('a.EXE'))
   const results=await Promise.all([first,extract('a.exe',1),...Array.from({length:152},(_,i)=>extract(i+'.exe'))])
   assert(results.every(r=>r==='data:image/png;base64,iVBORok'))
   assert.equal(total,154);assert.equal(peak,2)
   await extract('A.exe');assert.equal(total,155)
   const broken=createExtractor((f,args,opts,done)=>({stdin:{on(){},end(){done(Error('timeout'),'iVBORok\niVBORtruncated')}}}))
   assert.deepEqual(await Promise.all([broken('1'),broken('2')]),['data:image/png;base64,iVBORok',null])
   assert.equal(await createExtractor(()=>{throw Error('missing')})('1'),null)
   console.log('PASS icon batching, dedup, bounded workers, partial output and retry')
 }
 const cwd=fs.realpathSync.native(root)
 const probe=path.join(cwd,'测试 程序.cjs')
 fs.writeFileSync(probe,"require('fs').writeFileSync('result.json',JSON.stringify([process.cwd(),...process.argv.slice(2)]))")
 const links=['个人 工作台.lnk','另一个名称.LNK','坏链接.lnk','文件.lnk'].map(n=>path.join(root,n))
 for(const f of links)fs.writeFileSync(f,'fixture')
 const shell={readShortcutLink:f=>({target:f===links[2]?path.join(root,'missing.exe'):f===links[3]?probe:exe,cwd,args:'"'+probe+'" "中文 参数" "A&B" '+links.indexOf(f)})}
 {
   const vm=require('node:vm')
   const source=fs.readFileSync(path.join(__dirname,'desktop/main.cjs'),'utf8').replace(/\r\n/g,'\n')
   const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'Pane IPC '))
   let args='',prompts=0,launched=null,remaining
   const apps=library(home,{readShortcutLink:()=>({target:exe,args})})
   const first=apps.saveGroup(0,'游戏',[]),second=apps.saveGroup(0,'常用',[])
   const handle=vm.runInNewContext(source.slice(source.indexOf('async function handle('),source.indexOf('\n}\n',source.indexOf('async function handle('))+2)+';handle',{
     apps,path,fs,picking:false,win:{webContents:{mainFrame:1}},
     app:{getPath:()=>home},process:{env:{}},dialog:{showOpenDialog:()=>({filePaths:[home]}),showMessageBox(){prompts++;return {response:0}}},
     launcher:{launch:r=>{launched=r.id},scan:async(roots,deep)=>({files:[links[deep?1:0]],errors:deep?['skip']:[]})},
     core:{busy:()=>false,request:r=>{remaining=r.paths;return {}}}
   })
   const drop=(groupId,paths)=>handle({senderFrame:1},{op:'drop',groupId,paths,appDrop:true})
   await drop(first,[links[0],links[1],links[0],probe])
   assert.deepEqual(remaining,[probe])
   const id=apps.list()[0].id
   await drop(second,[links[0],links[1]])
   await drop(second,[links[0]])
   assert.equal(apps.list().length,2)
   assert.deepEqual(apps.groups().map(g=>g.ids),[[1,2],[1,2]])
   await handle({senderFrame:1},{op:'launchApp',ids:[id]})
   assert.equal(launched,id)
   assert.equal(prompts,0)
   args='changed'
   await drop(first,[links[0]])
   assert.equal(prompts,0)
   assert.equal(apps.get(id).args,'changed')
   launched=null
   for(const op of ['desktop','folder']){
     args=op
     const result=await handle({senderFrame:1},{op,groupId:first})
     assert.equal(result.scan,undefined)
     assert.equal(result.group,first)
     assert.match(result.notice,/新增或更新 1 项/)
     if(op==='folder')assert.match(result.notice,/不可读目录/)
   }
   assert.equal(apps.get(id).args,'desktop')
   assert.equal(prompts,0)
   assert.equal(launched,null)
   console.log('PASS direct desktop, folder and changed shortcut imports without prompts or execution')
   args=''
   apps.dropGroup(second)
   await assert.rejects(drop(second,[links[2]]),/不存在/)
   assert.equal(apps.list().length,2)
   const direct=await apps.inspect([exe])
   apps.commit(direct,[0],first)
   assert.equal(apps.list().length,3)
   apps.close()
   console.log('PASS IPC launch, mixed drop, overlap, dedup, changed arguments, deleted group and direct EXE')
 }
 let db=library(root,shell)
 assert.equal(db.appearance().theme,'light')
 assert.throws(()=>db.appearance({theme:'dark',alpha:120,blur:5}))
 assert.throws(()=>db.appearance({theme:'invalid',alpha:null,blur:null}))
 db.appearance({theme:'dark',alpha:0,blur:100})
 assert.equal(db.appearance().alpha,0)
 {
   const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'Pane Repair '))
   let args='v1',target=exe
   const test=library(home,{readShortcutLink:()=>({target,args,cwd})})
   await test.add([links[0]])
   const id=test.list()[0].id
   test.toggle(id);test.setIcon(id,'custom');test.saveGroup(0,'工作',[id])
   assert.equal(await test.repair(id,()=>assert.fail('不应提示修复')),false)
   const raw=new (require('node:sqlite').DatabaseSync)(path.join(home,'applications.db'))
   raw.prepare('UPDATE apps SET exe=?,sortKey=9').run(path.join(home,'gone.exe'))
   raw.close()
   const saved=test.get(id)
   args='v2'
   assert.equal(await test.repair(id,()=>false),false)
   await assert.rejects(test.repair(id,()=>{args='v3';return true}),/变化/)
   target='bad.txt'
   await assert.rejects(test.repair(id,()=>true),/不可用/)
   assert.deepEqual(test.get(id),saved)
   target=exe
   assert.equal(await test.repair(id,(old,next)=>old.exe===saved.exe&&next.args==='v3'),true)
   assert.deepEqual({...test.get(id)},{...saved,exe:exe,args:'v3'})
   assert.deepEqual(test.groups()[0].ids,[id])
   assert.deepEqual(await test.audit(),[])
   await test.add(links.slice(1,3))
   const raw2=new (require('node:sqlite').DatabaseSync)(path.join(home,'applications.db'))
   raw2.prepare('UPDATE apps SET exe=?').run(path.join(home,'gone-again.exe'))
   raw2.close()
   target='bad.txt'
   const failed=await test.audit()
   assert.equal(failed.filter(r=>r.error).length,3)
   assert.throws(()=>test.repairBatch(failed,[0]),/可修复/)
   target=exe
   const audit=await test.audit()
   const before=test.list()
   assert.equal(audit.length,3)
   assert.throws(()=>test.repairBatch(audit,[]),/请选择/)
   assert.throws(()=>test.repairBatch(audit,[0,5]),/可修复/)
   assert.deepEqual(test.list(),before)
   args='swapped'
   await test.add([audit[1].old.source])
   args='v3'
   const prior=test.list()
   assert.throws(()=>test.repairBatch(audit,[0,1]),/变化/)
   assert.deepEqual(test.list(),prior)
   const current=await test.audit()
   assert.equal(current.length,2)
   assert.match(test.repairBatch(current,[0,0]).notice,/修复 1 项/)
   assert.equal((await test.audit()).length,1)
   test.repairBatch(current,[1])
   assert.deepEqual(await test.audit(),[])
   assert.deepEqual(test.groups()[0].ids,[id])
   const mode=require('./desktop/icons.cjs').EXE_ICON
   test.setIcon(id,mode)
   test.close()
   const reopened=library(home,shell)
   assert.equal(reopened.get(id).customIcon,mode)
   reopened.setIcon(id,null)
   assert.equal(reopened.get(id).customIcon,null)
   reopened.close()
   console.log('PASS batch audit, invalid links, stale record rollback, partial repair, dedup')
   console.log('PASS missing-target repair, cancel, changed link, invalid link, preserved metadata')
 }
 const found=await scan([root,root],true)
 assert.equal(found.files.length,4)
 const preview=await db.inspect(links)
 assert.deepEqual(preview.map(x=>x.status),['新增','新增','跳过','跳过'])
 assert.equal(db.list().length,0)
 const testGroup=db.saveGroup(0,'预览',[])
 assert.throws(()=>db.commit(preview,[0,2],testGroup))
 assert.equal(db.list().length,0)
 db.commit(preview,[0],testGroup)
 assert.equal(db.list().length,1)
 assert.equal(db.groups()[0].ids.length,1)
 const again=await db.inspect(links)
 assert.equal(again[0].status,'已有')
 db.commit(again,[0],testGroup)
 assert.equal(db.groups()[0].ids.length,1)
 const read=shell.readShortcutLink
 shell.readShortcutLink=f=>({...read(f),args:'changed'})
 assert.throws(()=>db.commit(again,[1],0),/已变化/)
 const updated=await db.inspect(links)
 assert.equal(updated[0].status,'更新')
 db.commit(updated,[0],0)
 assert.equal(db.get(db.list()[0].id).args,'changed')
 shell.readShortcutLink=read
 db.dropGroup(testGroup)
 console.log('PASS preview, selective import, rollback, grouping, update, changed link')
 assert.equal((await db.add(links)).skipped.length,2)
 assert.equal(db.list().length,2)
 assert.match((await db.add(links)).notice,/已有 2/)
 db.close()
 db=library(root,shell)
 const r=db.get(db.list().find(x=>x.name==='个人 工作台').id)
 assert.equal(r.exe,exe)
 assert.equal(db.list().length,2)
 const last=db.list()[1]
 db.toggle(last.id)
 await db.add(links)
 db.close()
 db=library(root,shell)
 assert.equal(db.list()[0].id,last.id)
 assert.equal(db.list()[0].favorite,1)
 db.toggle(last.id)
 assert.equal(db.get(last.id).favorite,0)
 console.log('PASS favorite order, reimport, restart, unpin')
 const original=db.list()
 db.move(original[1].id,original[0].id,false)
 db.close()
 db=library(root,shell)
 assert.equal(db.list()[0].id,original[1].id)
 db.toggle(original[1].id)
 assert.throws(()=>db.move(original[0].id,original[1].id,false))
 db.toggle(original[1].id)
 db.move(original[1].id,original[0].id,true)
 assert.deepEqual(db.list(),original)
 const search=require('./desktop/search.js')
 for(const [name,q] of [['微信','wx'],['百度网盘','bdwp'],['剪映专业版','jyzyb'],['汽水音乐','qsyy']]){
   assert.equal(search.filter([{name:'test',exe:q},{name,exe:'test'}],q)[0].name,name)
 }
 console.log('PASS order, restart, pin boundary, search')
 const g=db.saveGroup(0,'设计',[r.id,last.id,r.id])
 const g2=db.saveGroup(0,'常用',[r.id])
 assert.throws(()=>db.saveGroup(0,'设计',[]))
 assert.throws(()=>db.saveGroup(g,'错误',[999999]))
 db.close();db=library(root,shell)
 assert.equal(db.appearance().theme,'dark')
 assert.equal(db.appearance().blur,100)
 db.appearance({theme:'system',alpha:null,blur:null})
 console.log('PASS independent Pane glass, theme validation and restart')
 assert.equal(db.groups()[0].name,'设计')
 assert.equal(db.groups()[0].ids.length,2)
 db.saveGroup(g,'绘图',[last.id])
 assert.equal(db.groups()[0].name,'绘图')
 db.dropGroup(g)
 assert.equal(db.list().length,2)
 assert.deepEqual(db.groups()[0].ids,[r.id])
 console.log('PASS groups, overlap, dedup, rollback, restart, rename, remove group')
 if(windows){
   await launch(r)
   const result=path.join(root,'result.json')
   for(let i=0;i<100&&!fs.existsSync(result);i++)await new Promise(r=>setTimeout(r,50))
   const [dir,...args]=JSON.parse(fs.readFileSync(result,'utf8'))
   assert.equal(dir.toLowerCase(),cwd.toLowerCase())
   assert.deepEqual(args,['中文 参数','A&B','0'])
   console.log('PASS Windows native argument and cwd round trip')
 }else{
   await launch(r,(file,args,opts)=>{
     assert.equal(file,exe)
     assert.deepEqual(args,[shell.readShortcutLink(r.source).args])
     assert.equal(opts.shell,false)
     assert.equal(opts.cwd,'C:')
     const proc=new (require('node:events').EventEmitter)()
     proc.unref=()=>{}
     setImmediate(()=>proc.emit('spawn'))
     return proc
   })
   console.log('PASS simulated spawn options (Windows native launch pending)')
 }
 db.remove(r.id)
 assert.deepEqual(db.groups()[0].ids,[])
 assert.equal(db.list().length,1)
 assert(fs.existsSync(links[0]))
 db.close()
 console.log('PASS scan, reject missing/non-exe, two aliases, dedup, reopen, name, remove')
}
setImmediate(()=>run().catch(e=>{console.error(e);process.exitCode=1}))

{
 const motion=require('./desktop/motion.js')()
 motion.size(62,25)
 motion.move(100,0)
 const a=motion.frame(16).x,b=motion.frame(32).x
 assert(a>0&&b>a&&b<100)
 motion.move(200,35)
 const c=motion.frame(50).x
 assert(c>b&&c<300)
 motion.move(-300,55)
 assert(motion.frame(66).x<c)
 for(let t=80;t<1000;t+=16)motion.frame(t)
 assert.equal(motion.frame(1000).x,0)
 motion.move(90,1010)
 for(let t=1020;t<2000;t+=8)motion.frame(t)
 assert.equal(motion.frame(2000).x,62)
 motion.move(1e4,2010)
 assert.equal(motion.frame(2200,true).x,1550)
 motion.size(76,22)
 assert.equal(motion.frame(2210).x,1672)
 motion.drag(500)
 motion.move(600,2300)
 const midway=motion.frame(2316).x
 motion.move(-12,2317)
 assert(motion.frame(2332).x<midway)
 assert.equal(motion.drag(-10),0)
 motion.tune(0);motion.move(200,2400)
 const fast=motion.frame(2416).x
 motion.drag(0);motion.tune(100);motion.move(200,2400)
 assert(motion.frame(2416).x<fast)
 motion.drag(350);motion.move(0,2500,false)
 assert.equal(motion.frame(2516,true).x,380)
 console.log('PASS continuous scroll, small reversal, inertia, drag, snap, bounds, resize')
}

{
 const g=require('./desktop/groups.js')
 const rows=[{id:7,favorite:1},{id:4},{id:2},{id:9}]
 const groups=[{id:1,name:'办公',ids:[2,7]},{id:2,name:'设计',ids:[4,7]}]
 const a=g.view(rows,groups,1,{1:2,2:4})
 assert.deepEqual(a.choices.map(x=>x.rows.map(r=>r.id)),[[7,4,2,9],[7],[9],[7,2],[7,4]])
 assert.equal(a.index,1)
 assert.equal(g.view(rows,groups,3,{}).active.id,0)
 assert.equal(g.view(rows,groups,1,{1:9}).index,0)
 assert.equal(g.view([],[],-1,{}).active.rows.length,0)
 console.log('PASS Dock groups, shared order, overlapping groups, anchors, empty and deleted groups')
}

{
const vm=require('node:vm'),paneSearch=require('./desktop/search.js')
const html=fs.readFileSync('./desktop/index.html','utf8')
const nodes=new Map()
const element=(tag,textContent='')=>({tag,textContent,children:[],append(...args){this.children.push(...args)},replaceChildren(...args){this.children=args},showModal(){},close(){this.onclose()}})
for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],element('div'))
const $=key=>{assert(nodes.has(key),key);return nodes.get(key)}
const src=fs.readFileSync('./desktop/renderer.js','utf8')
{
 let time=0,calls=0
 const make=tag=>({tag,isConnected:true,classList:{add(){}},replaceChildren(img){this.img=img},set src(v){if(v==='data:image/png;bad')this.onerror();else this.onload?.()}})
 const api={icon:async()=>++calls===1?'data:image/png;bad':'data:image/png;ok'}
 const code=src.slice(src.indexOf('const iconCache='),src.indexOf('const selected=new Set()'))
 const {appIcon,pruneIcons,iconCache}=vm.runInNewContext(code+'\n;({appIcon,pruneIcons,iconCache})',{Date:{now:()=>time},setTimeout:()=>{},api,element:make})
 ;(async()=>{
   const item={id:7,name:'Test',exe:'example.exe'}
   const a=appIcon(item)
   await new Promise(done=>setImmediate(done));assert(!a.img)
   appIcon(item);assert.equal(calls,1)
   time=5100
   const b=appIcon(item)
   await new Promise(done=>setImmediate(done));assert.equal(b.img.tag,'img')
   assert.equal(appIcon(item).img.tag,'img','cached icon is present before the next paint')
   assert.equal(calls,2)
   pruneIcons([item]);assert.equal(iconCache.size,1)
   pruneIcons([]);assert.equal(iconCache.size,0)
   console.log('PASS damaged image fallback, retry and cache cleanup')
 })()
}
{
 const seen=[]
 const context=vm.createContext({applications:true,groupFilter:2,state:{groups:[{id:2},{id:3}]},
   $,busy:false,summary(){},paint(){},note(){},api:{cancelScan(){}},chooseScan:(_,id)=>{seen.push(id);return null}})
 $('search').value=''
 vm.runInContext(src.slice(src.indexOf('function importGroup'),src.indexOf('function chooseScan'))+
   src.slice(src.indexOf('async function run(fn,'),src.indexOf('function dropZone')),context)
 const pending=context.run(async()=>{context.groupFilter=3;return {scan:[]}})
 pending.then(()=>assert.deepEqual(seen,[2]))
 for(const id of [0,-1,-2,99]){
   context.groupFilter=id
   assert.equal(context.importGroup(),0)
 }
 context.groupFilter=2
 $('search').value='query'
 assert.equal(context.importGroup(),0)
 console.log('PASS async scan group snapshot and default filters')
}
const scan=vm.runInNewContext(src.slice(src.indexOf('function chooseScan'),src.indexOf('async function run('))+';chooseScan',{$,element,paneSearch,document:{createElement:element},state:{groups:[{id:2,name:'test'}]},groupFilter:2,floatGroup:0,Option:function(t,v){return {t,v}}})
;(async()=>{
 const result=scan({audit:true,scan:[{name:'one',status:'可修复',args:'abc',exe:'new',source:'link',previous:'old',cwd:'cwd'},{name:'two',status:'需检查',error:'missing'}]})
 assert($('scanGroup').hidden&&$('scanSave').disabled)
 assert($('scanRows').children[1].children[0].disabled)
 $('scanAll').onclick()
 assert(!$('scanSave').disabled)
 $('scanSave').onclick()
 assert.equal(JSON.stringify(await result),'{"ids":[0],"group":0}')
 const normal=scan({scan:[{name:'ok',status:'新增',source:'C:/Public/ok.lnk'},{name:'微信',status:'更新',exe:'D:/app.exe'}]})
 const search=q=>{$('scanQuery').value=q;$('scanQuery').oninput()}
 search('PUBLIC');assert.equal($('scanRows').children.length,1)
 assert.match($('scanCount').textContent,/隐藏 1/)
 search('wx');assert.equal($('scanRows').children.length,1)
 $('scanOnly').onclick()
 search('');assert(!$('scanRows').children[0].children[0].checked)
 assert($('scanRows').children[1].children[0].checked)
 search('missing');assert($('scanOnly').disabled)
 search('APP.EXE');assert.equal($('scanRows').children.length,1)
 assert(!$('scanGroup').hidden&&!$('scanSave').disabled)
 $('scanCancel').onclick();assert.equal(await normal,null)
 const store=scan({catalog:'store',scan:[{name:'ChatGPT',status:'已有',source:'shell:AppsFolder\\Test_abcdefghijklm!App'}]})
 assert($('scanSave').disabled)
 assert.equal($('scanTitle').textContent,'添加商店应用')
 search('abcdefghijklm')
 $('scanAll').onclick()
 $('scanGroup').value='2'
 $('scanSave').onclick()
 assert.equal(JSON.stringify(await store),'{"ids":[0],"group":2}')
 console.log('PASS catalog defaults to no selection, AUMID filtering and existing app grouping')
 console.log('PASS repair UI selection, disabled rows, normal import reset')
})()
}

{
 const src=fs.readFileSync(path.join(__dirname,'desktop/renderer.js'),'utf8'),vm=require('node:vm')
 const tasks=[],tick=()=>new Promise(done=>setImmediate(done))
 let calls=0
 const api={icon:async()=>++calls===2?'data:image/png;ok':null}
 const element=()=>({isConnected:true,getClientRects(){return [1]},classList:{add(){}},
   replaceChildren(img){this.img=img},set src(v){this.onload()}})
 const code=src.slice(src.indexOf('const iconCache='),src.indexOf('const selected=new Set()'))
 const {appIcon,pruneIcons}=vm.runInNewContext(code+'\n;({appIcon,pruneIcons})',
   {api,element,setTimeout:(fn,delay)=>{assert(delay>=0&&delay<=5000);tasks.push(fn)}})
 ;(async()=>{
   const item={id:10,name:'Store',exe:''}
   const first=appIcon(item),second=appIcon(item)
   await tick()
   assert.equal(tasks.length,1)
   tasks.shift()()
   await tick()
   assert(first.img&&second.img)
   assert.equal(calls,2)
   const gone=appIcon({...item,id:11}),hidden=appIcon({...item,id:12})
   await tick()
   gone.isConnected=false
   hidden.getClientRects=()=>[]
   tasks.splice(0).forEach(fn=>fn())
   await tick()
   assert.equal(calls,4)
   const bad=appIcon({...item,id:13})
   await tick()
   tasks.shift()()
   await tick()
   assert(!bad.img)
   assert.equal(calls,6)
   assert.equal(tasks.length,0)
   const stale=appIcon({...item,id:14})
   await tick()
   pruneIcons([])
   tasks.shift()()
   assert(!stale.img)
   assert.equal(calls,7)
   console.log('PASS one shared automatic icon retry, no loops, hidden, detached and stale tiles skipped')
 })()
}
