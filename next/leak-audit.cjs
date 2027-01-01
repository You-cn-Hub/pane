'use strict'
// Explicit Windows acceptance, never part of npm test. Do not pass an installed profile.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const assert=require('node:assert/strict'),cp=require('node:child_process')
const temp=require('./desktop/temp.cjs'),release=require('./desktop/releases.cjs')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function stats(dir,filter){
 const result={dirs:0,bytes:0}
 function visit(file){
   const s=fs.lstatSync(file)
   if(s.isSymbolicLink())return
   if(s.isFile())result.bytes+=s.size
   if(s.isDirectory())for(const name of fs.readdirSync(file))visit(path.join(file,name))
 }
 if(fs.existsSync(dir))for(const e of fs.readdirSync(dir,{withFileTypes:true})){
   if(e.isDirectory()&&filter.test(e.name)){result.dirs++;visit(path.join(dir,e.name))}
 }
 return result
}
function snapshot(){
 return {shared:stats(os.tmpdir(),/^_?pane[- ]/i),owned:stats(temp.root,/.*/)}
}
async function measure(label,fn){
 const before=snapshot()
 let pass=false
 try{await fn();pass=true}
 finally{
   const after=snapshot()
   console.log(JSON.stringify({label,before,after,pass}))
   assert.deepEqual(after,before)
 }
}
async function asset(){
 const base='https://github.com/You-cn-Hub/pane/releases',tag='next-p2.80-preview.1'
 const name='Pane-Next-P2.80-win-x64.zip',url=base+'/download/'+tag+'/'+name
 const response=await fetch(base+'/expanded_assets/'+tag,{redirect:'error',signal:AbortSignal.timeout(30000)})
 assert(response.ok)
 const html=await response.text(),i=html.indexOf('href="'+new URL(url).pathname+'"')
 assert(i>=0)
 const digest=html.slice(i,i+2700).match(/sha256:[0-9a-f]{64}/)?.[0]
 assert.equal(digest,'sha256:9f7b0ba1675b2524c8b510471ff14602410dfe28be620af408e67014a250f97c')
 const head=await fetch(url,{method:'HEAD',signal:AbortSignal.timeout(30000)})
 assert(head.ok&&new URL(head.url).origin==='https://release-assets.githubusercontent.com')
 const size=Number(head.headers.get('content-length'))
 assert.equal(size,165571055)
 // Only this explicit compatibility test uses an earlier comparison version.
 const entry=release.catalog([{html_url:base+'/tag/'+tag,tag_name:tag,prerelease:true,
   assets:[{name,state:'uploaded',browser_download_url:url,size,digest}]}],'0.2.79-preview.1').preview
 assert(entry.newer&&entry.asset)
 return entry
}
async function online(){
 for(let i=1;i<=5;i++)await measure('official P2.80 #'+i,async()=>{
   const entry=await asset()
   const result=await release.stage(entry,fs.realpathSync.native(__dirname),new AbortController().signal)
   assert(result.verified&&!result.dir)
 })
}
// Spawn the actual executable directly. A launcher wrapper PID may outlive or
// precede the real window. Always stop the exact child before returning its lease.
async function withPortable(source,test){
 source=path.resolve(source)
 if(fs.existsSync(path.join(source,'PaneData'))||fs.lstatSync(source).isSymbolicLink())throw Error('Use a clean portable build')
 return temp.using('normal',async work=>{
   const dir=path.join(work.dir,'portable')
   fs.cpSync(source,dir,{recursive:true,filter:file=>!fs.lstatSync(file).isSymbolicLink()&&path.basename(file).toLowerCase()!=='panedata'})
   return test({dir,work,launch:(fn,refs=[])=>launch(dir,work,fn,refs)})
 })
}
async function launch(dir,work,fn,refs){
 const {chromium}=require('playwright-core')
   const child=cp.spawn(path.join(dir,'Pane-Next.exe'),['--remote-debugging-port=0',...(refs.length?['--pane-send-to','--',...refs]:[])],{cwd:dir,windowsHide:true,
     env:{...work.env,LOCALAPPDATA:work.dir,APPDATA:work.dir,PANE_TEST_LOCALAPPDATA:path.dirname(path.dirname(temp.root))},stdio:['ignore','ignore','pipe']})
   const closed=new Promise((resolve,reject)=>{child.once('close',resolve);child.once('error',reject)})
   const timeout=setTimeout(()=>child.kill(),120000)
   let browser
   try{
     const endpoint=await Promise.race([closed.then(()=>{throw Error('early exit')}),new Promise(resolve=>child.stderr.on('data',b=>{
       const m=String(b).match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/[^\s]+)/)
       if(m)resolve(m[1])
     }))])
     browser=await chromium.connectOverCDP(endpoint)
     const context=browser.contexts()[0]
     let page
     for(let n=0;n<80&&!page;n++){page=context.pages().find(p=>p.url().endsWith('/index.html'));await sleep(150)}
     assert(page)
     page.setDefaultTimeout(8000)
     await page.waitForFunction(()=>typeof firstLoad!=='undefined'&&typeof window.pane?.quit==='function')
     await page.evaluate(()=>firstLoad.then(()=>true))
     const result=await fn({page,context,pid:child.pid})
     await page.waitForFunction(()=>!busy)
     await page.evaluate(()=>window.pane.quit()).catch(()=>{})
     clearTimeout(timeout)
     const guard=setTimeout(()=>child.kill(),12000)
     closed.then(()=>clearTimeout(guard),()=>clearTimeout(guard))
     assert.equal(await closed,0)
     return result
   }finally{
     clearTimeout(timeout)
     const forced=child.exitCode===null&&child.signalCode===null
     if(forced)child.kill()
     await closed.catch(()=>{})
     await browser?.close().catch(()=>{})
     if(forced)await sleep(1500)
   }
}
async function normal(source){
 for(let i=1;i<=5;i++)await measure('normal #'+i,()=>withPortable(source,({launch})=>launch(async({page,context})=>{
     await page.click('#guideSkip')
     await page.click('#files')
     await page.waitForFunction(()=>!busy)
     for(let k=0;k<80&&!context.pages().some(p=>p.url().endsWith('#dock'));k++)await sleep(120)
     assert(context.pages().some(p=>p.url().endsWith('#dock')))
 })))
}
async function interrupted(source){
 await measure('failed UI assertion',()=>assert.rejects(withPortable(source,({launch})=>launch(async({page})=>{
   await page.waitForSelector('#guideSkip')
   throw Error('deliberate UI failure')
 })),/deliberate UI failure/))
}
async function activateCheck(){
 const {chromium}=require('playwright-core')
 await measure('isolated activation',()=>temp.using('switch',async work=>{
   const old=path.join(work.dir,'old','PaneData'),desktop=path.join(work.dir,'sandbox')
   fs.mkdirSync(old,{recursive:true});fs.mkdirSync(desktop)
   fs.writeFileSync(path.join(old,'fixture.txt'),'synthetic')
   const env={...work.env,PANE_TEST_LOCALAPPDATA:desktop,LOCALAPPDATA:desktop,APPDATA:desktop}
   const prepare=cp.spawnSync(process.execPath,['-e',[
     "const release=require('./desktop/releases.cjs')",
     "require('./leak-audit.cjs').asset().then(p=>release.stage(p,process.env.TEMP,new AbortController().signal,async()=>'activate')).then(x=>console.log(JSON.stringify(x)))"
   ].join(';')],{windowsHide:true,encoding:'utf8',env,timeout:360000})
   if(prepare.status)throw Error('staging failed '+prepare.stderr.slice(0,140))
   const {dir,choice}=JSON.parse(prepare.stdout)
   assert.equal(choice,'activate')
   assert.equal(path.dirname(dir),work.dir)
   assert(!fs.existsSync(path.join(dir,'PaneData')))
   const script=fs.readFileSync(path.join(__dirname,'desktop','activate.ps1'),'utf8')
   const encoded=Buffer.from('& {\n'+script+'\n} -IsolatedCheck -ShortcutDirectory $env:PANE_TEST_LOCALAPPDATA','utf16le').toString('base64')
   const run=cp.spawnSync(release.ps,['-NoProfile','-NonInteractive','-EncodedCommand',encoded],
     {stdio:'ignore',windowsHide:true,timeout:80000,env:{...env,PANE_PARENT_ID:String(prepare.pid),PANE_OLD_DATA:old,PANE_NEW_DIR:dir}})
   const profile=path.join(dir,'PaneData')
   const port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]
   assert(/^\d+$/.test(port))
   const browser=await chromium.connectOverCDP('http://127.0.0.1:'+port)
   const page=browser.contexts()[0].pages().find(p=>p.url().endsWith('/index.html'))
   try{
     assert(page)
     assert.equal(run.status,0)
     for(const d of [profile,old])assert.equal(fs.readFileSync(path.join(d,'fixture.txt'),'utf8'),'synthetic')
     assert(fs.existsSync(path.join(desktop,'Pane '+path.basename(dir)+'.lnk')))
     assert(!fs.readdirSync(dir).some(x=>x.startsWith('_profile-')))
     assert(!fs.readdirSync(path.join(desktop,'Pane','tmp')).length)
   }finally{
     await page?.evaluate(()=>window.pane.quit()).catch(()=>{})
     await browser.close().catch(()=>{})
     await sleep(2000)
   }
 }))
}
module.exports={asset,measure,snapshot,withPortable}
if(require.main===module){
 const mode=process.argv[2]
 ;(mode==='activate'?activateCheck():mode==='online'?online():mode==='interrupt'?interrupted(process.argv[3]):mode==='normal'?normal(path.resolve(process.argv[3])):Promise.reject(Error('Choose online, activate or normal <clean portable>')))
   .catch(e=>{console.error(e.message.slice(0,300));process.exitCode=1})
}
