if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),vm=require('node:vm')
const {DatabaseSync}=require('node:sqlite')
const {library}=require('./desktop/launcher.cjs')
const {stage,verify,release,runtime}=require('./portable.cjs')
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'Pane quality '))
async function run(){
 const rendererCode=fs.readFileSync('desktop/renderer.js','utf8')
 const chooseTarget=vm.runInNewContext(rendererCode.slice(rendererCode.indexOf('function deliveryTarget('),rendererCode.indexOf('function describeDockDrop('))+';deliveryTarget')
 assert.equal(chooseTarget('lost',['other','lost'],['lost']),'')
 assert.equal(chooseTarget('lost',['other']),'')
 assert.equal(chooseTarget('',['other']),'')
 assert.equal(chooseTarget(null,['one','two']),'')
 assert.equal(chooseTarget(null,['one']),'one')
 assert.equal(chooseTarget('one',['one','two'],[],'two'),'two')
 assert.equal(chooseTarget('one',['two','one']),'one')
 console.log('PASS no silent destination switch after disconnection, unpin or restart; explicit picker wins')
 const formatBytes=vm.runInNewContext(rendererCode.slice(rendererCode.indexOf('const size='),rendererCode.indexOf('const labels='))+';size')
 for(const [bytes,label] of [[0,'0 字节'],[78,'78 字节'],[1023,'1023 字节'],[1024,'1 KiB'],[1536,'1.5 KiB'],[1048575,'1 MiB'],[2**31,'2 GiB'],[2**41,'2 TiB']])
   assert.equal(formatBytes(bytes),label)
 console.log('PASS file and selection sizes from exact bytes through large binary units')
 const file=path.join(root,'applications.db')
 const db=new DatabaseSync(file)
 db.exec('CREATE TABLE apps(id INTEGER PRIMARY KEY AUTOINCREMENT,source TEXT UNIQUE COLLATE NOCASE,name TEXT,exe TEXT,args TEXT,cwd TEXT)')
 const insert=db.prepare('INSERT INTO apps(source,name,exe,args,cwd) VALUES(?,?,?,?,?)')
 for(const arg of ['','--fixture'])insert.run('App'+arg+'.lnk','App',process.execPath,arg,root)
 db.close()
 let apps=library(root,{})
 let prompts=0,launches=0,response=0
 const src=fs.readFileSync('desktop/main.cjs','utf8').replace(/\r\n/g,'\n')
 const handle=vm.runInNewContext(src.slice(src.indexOf('async function handle('),src.indexOf('\n}\n',src.indexOf('async function handle('))+2)+';handle',{
   apps,path,fs,picking:false,win:{webContents:{mainFrame:1}},launcher:{launch(){launches++}},
   core:{busy:()=>false},dialog:{showMessageBox(){prompts++;return {response}}}
 })
 const click=id=>handle({senderFrame:1},{op:'launchApp',ids:[id]})
 await click(1);assert.equal(prompts,0)
 await click(2);assert.equal(launches,1);assert.equal(apps.get(2).review,1)
 assert.throws(()=>apps.approveLaunch({...apps.get(2),args:'changed'}),/变化/)
 response=1
 await click(2);await click(2)
 assert.equal(launches,3);assert.equal(prompts,2)
 apps.close();apps=library(root,{})
 assert.equal(apps.get(2).review,0)
 apps.close()
 console.log('PASS legacy parameter review, cancellation, stale approval, trusted repeat and restart')
 const renderer=fs.readFileSync('desktop/renderer.js','utf8')
 const button={}
 let group=5,called
 const ctx={applications:true,$:()=>button,importGroup:()=>group,run:fn=>{group=9;fn()},api:{pick:(...args)=>{called=args}}}
 vm.runInNewContext(renderer.slice(renderer.indexOf("$('pick').onclick"),renderer.indexOf("$('apps').onclick")),ctx)
 button.onclick();assert.deepEqual(called,[5,true])
 ctx.applications=false;group=0
 button.onclick();assert.deepEqual(called,[0,false])
 console.log('PASS picker snapshots group and application versus shelf mode')
 const source=path.join(root,'source'),dist=path.join(root,'dist'),out=path.join(root,'portable')
 fs.mkdirSync(path.join(dist,'resources'),{recursive:true})
 fs.writeFileSync(path.join(dist,'electron.exe'),'dummy')
 fs.writeFileSync(path.join(dist,'resources','default_app.asar'),'dummy')
 fs.mkdirSync(path.join(dist,'PaneData'))
 fs.mkdirSync(source)
 for(const f of ['desktop','shelf.mjs','package.json','package-lock.json','THIRD-PARTY-NOTICES.md']){
   fs.cpSync(f,path.join(source,f),{recursive:true})
 }
 for(const helper of ['Picker.exe','IconReader.exe','Focus.exe','Relocate.exe','ClipWatch.exe','InboxStorage.exe'])fs.writeFileSync(path.join(source,'desktop',helper),'fixture')
 fs.writeFileSync(path.join(source,'desktop','unrelated.db'),'fixture')
 const app=stage(out,dist,source)
 assert(!fs.existsSync(path.join(out,'PaneData')))
 assert(!fs.existsSync(path.join(out,'resources','default_app.asar')))
 assert(fs.existsSync(path.join(out,'resources','portable.flag')))
 assert(!fs.existsSync(path.join(app,'desktop','unrelated.db')))
 assert.throws(()=>stage(out,dist,source),/EEXIST/)
 for(const f of fs.readdirSync('desktop').filter(f=>/\.(m?js|cjs|html|css)$/.test(f)))assert(runtime.includes(f),f)
 for(const dep of ['@a2a-js/sdk','jose','imapflow'])fs.cpSync(path.join('node_modules',dep),path.join(app,'node_modules',dep),{recursive:true})
 await verify(app)
 assert.equal(typeof require(path.join(app,'desktop/relay.cjs')).relay,'function')
 console.log('PASS isolated staging, runtime completeness, SDK imports, licenses and refusal to reuse a profile')
 const {label,tag}=release(require('./package.json').version)
 assert.throws(()=>release('1.0.0'))
 assert.equal(tag,'next-'+label.toLowerCase()+'-'+require('./package.json').version.split('-')[1])
 const workflow=fs.readFileSync('../.github/workflows/preview-release.yml','utf8')
 assert(workflow.includes('ref: ${{ github.sha }}')&&workflow.includes('--target $env:GITHUB_SHA'))
 assert(workflow.includes('npm --prefix next run portable')&&!workflow.includes('P2.32'))
 assert(src.includes("document.getElementById('files').click()"))
 assert(renderer.includes("iconCache.clear();return run(api.list)"))
 console.log('PASS release version, tested SHA, shared packaging command and awaited shelf smoke check')
}
run().catch(e=>{console.error(e);process.exitCode=1})

function testFilteredCopy(){
 const source=require('node:fs').readFileSync('desktop/renderer.js','utf8')
 const controls={search:{value:'one'}}
 const calls=[],prompts=[]
 const ctx={
   $:id=>controls[id]??={},
   state:{rows:[{id:1,path:'A/one',bytes:10,state:'ready'},{id:2,path:'B/two',bytes:20,state:'failed'}]},
   selected:new Set([1,2]),target:'out',busy:false,name:String,size:String,
   confirm:text=>{prompts.push(text);return ctx.accept},
   run:fn=>fn(),api:{send:(ids,to)=>calls.push([[...ids],to])}
 }
 require('node:vm').runInNewContext(
   source.slice(source.indexOf('const writable='),source.indexOf('const note='))+
   source.slice(source.indexOf('function shelfSelection'),source.indexOf('let cursor='))+
   source.match(/^\$\('send'\).onclick=.*$/m)[0],ctx)
 ctx.summary()
 assert.match(controls.count.textContent,/隐藏已选 1 项/)
 assert.equal(controls.all.textContent,'取消可见')
 controls.send.onclick()
 assert.match(prompts[0],/1 项.*隐藏.*\n全部复制到 out/)
 assert.equal(calls.length,0)
 assert.equal(ctx.selected.size,2)
 ctx.accept=true
 controls.search.value='missing'
 ctx.summary()
 assert.match(controls.count.textContent,/隐藏已选 2 项/)
 controls.send.onclick()
 assert.deepEqual(calls,[[[1,2],'out']])
 controls.search.value=''
 ctx.summary()
 assert(!controls.count.textContent.includes('隐藏'))
 controls.send.onclick()
 assert.equal(prompts.length,2)
 assert.equal(calls.length,2)
 console.log('PASS shelf filtered selection, hidden count, cancel, confirm and unfiltered copy')
}
testFilteredCopy()

function testShelfSources(){
 const source=require('node:fs').readFileSync('desktop/renderer.js','utf8')
 const controls={search:{value:'one'}}
 const rows=['C:\\A\\one.txt','C:/A/two.txt','D:/A/one.txt','//host/share/test.txt']
   .map((path,id)=>({id,path,state:'ready',bytes:10}))
 const ctx={$:id=>controls[id]??={},state:{rows},selected:new Set([0,1,2]),busy:false,target:null,size:String}
 require('node:vm').runInNewContext(
   source.slice(source.indexOf('const writable='),source.indexOf('const note='))+
   source.slice(source.indexOf('function shelfSelection'),source.indexOf('let cursor=')),ctx)
 ctx.summary()
 assert.equal(controls.count.textContent,'已选 3/4 项 · 30 · 2 个来源 · 隐藏已选 1 项')
 assert.equal(controls.count.title,'已选合计 30 字节\n2 项 · C:/A/\n1 项 · D:/A/')
 ctx.selected.clear()
 ctx.selected.add(3)
 ctx.summary()
 assert.equal(controls.count.title,'已选合计 10 字节\n1 项 · //host/share/')
 ctx.selected.clear()
 ctx.summary()
 assert.equal(controls.count.title,'')
 assert.match(controls.count.textContent,/0 个来源/)
 console.log('PASS selected folder counts, exact bytes, mixed separators, hidden rows, UNC and cleared selection')
}
testShelfSources()
