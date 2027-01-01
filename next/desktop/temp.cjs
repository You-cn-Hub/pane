'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {randomUUID}=require('node:crypto')
const {spawnSync}=require('node:child_process')
const win=process.platform==='win32'
const base=path.resolve(process.env.PANE_TEST_LOCALAPPDATA||process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share'),'Pane')
const root=path.join(base,'tmp'),logs=path.join(base,'logs')
const day=86400000
const prefix=/^(?:pane-(?:normal|switch|accept|test|stage|suite|audit|mcp|release-watch)|_Pane-P2\.\d{1,5}|Pane Guide)-[0-9a-f-]{36}$/
function canonical(dir){
 if(win&&!/^[a-z]:\\/i.test(dir))throw Error('Local directory required')
 for(let d=dir;;d=path.dirname(d)){
   const st=fs.lstatSync(d)
   if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unsafe work directory')
   if(path.dirname(d)===d)break
 }
 if(fs.realpathSync.native(dir)!==dir)throw Error('Redirected directory')
}
function ensure(dir){
 const parent=path.dirname(dir)
 if(!fs.existsSync(dir)){ensure(parent);fs.mkdirSync(dir,{recursive:true,mode:0o700})}
 canonical(dir)
}
function identity(dir){
 const s=fs.lstatSync(dir,{bigint:true})
 return s.dev+'/'+s.ino+'/'+s.birthtimeNs
}
function report(reason){
 try{
   ensure(logs)
   const name='leak-'+Date.now()+'-'+randomUUID()+'.json'
   const code=['stage','download','extract','digest','cancel','cleanup','activation','test','self-test','audit'].includes(reason)?reason:'other'
   fs.writeFileSync(path.join(logs,name),JSON.stringify({code,time:new Date().toISOString()}),{flag:'wx',mode:0o600})
   const files=fs.readdirSync(logs).filter(n=>/^leak-\d{13}-[0-9a-f-]{36}\.json$/.test(n)).sort()
   for(const n of files.slice(0,-3)){
     const file=path.join(logs,n),s=fs.lstatSync(file)
     if(s.isFile()&&s.nlink===1&&s.size<256&&/^\{"code":"[a-z-]+","time":"[0-9T:Z.-]+"\}$/.test(fs.readFileSync(file,'utf8')))fs.unlinkSync(file)
   }
 }catch{}
}
function owner(dir){
 if(path.dirname(dir)!==root||!prefix.test(path.basename(dir)))throw Error('Unowned')
 canonical(dir)
 const file=path.join(dir,'.pane-owner'),s=fs.lstatSync(file)
 if(!s.isFile()||s.nlink!==1||s.size>512)throw Error('Bad marker')
 const data=JSON.parse(fs.readFileSync(file,'utf8'))
 if(data.schema!=='pane-work-1'||data.name!==path.basename(dir)||data.identity!==identity(dir)||
    !Number.isSafeInteger(data.pid)||data.pid<1||!Number.isSafeInteger(data.created)||data.created<=0)throw Error('Bad owner')
 return data
}
function alive(pid){
 try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}
}
function purge(dir,detached){
 // Only ephemeral work owned by this module. Never descend through a reparse point.
 if(win){
   const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
   const script=fs.readFileSync(path.join(__dirname,'temp-guard.ps1'),'utf8')
   const result=spawnSync(ps,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
     {windowsHide:true,timeout:30000,stdio:'ignore',env:{...process.env,PANE_GUARD_DIR:dir,PANE_GUARD_ROOT:root,PANE_GUARD_GC:detached?'1':'0'}})
   return result.status===0&&!fs.existsSync(dir)
 }
 if(detached&&fs.readdirSync(dir,{recursive:true,withFileTypes:true}).some(e=>e.isSymbolicLink()))return false
 fs.rmSync(dir,{recursive:true})
 return true
}
function collect(now=Date.now(),attempted=new Set(),onAttempt=()=>{}){
 try{
   canonical(root)
   for(const name of fs.readdirSync(root)){
     if(!prefix.test(name)||attempted.has(name))continue
     try{
       const dir=path.join(root,name),data=owner(dir)
       if(now-data.created<=day||now-fs.lstatSync(dir).birthtimeMs<=day||alive(data.pid))continue
       attempted.add(name)
       onAttempt(name)
       purge(dir,true)
     }catch{} // best effort only
   }
 }catch{}
}
// Keep locks, process enumeration and large directory walks off the startup path.
function maintenance(now=Date.now()){
 const attempted=new Set()
 let running=false
 const ready=new Promise(resolve=>{
   try{
     if(!fs.existsSync(root))return resolve()
     const {Worker}=require('node:worker_threads')
     const worker=new Worker(__filename,{workerData:{paneMaintenance:1,now}})
     running=true
     worker.on('message',name=>{if(typeof name==='string'&&prefix.test(name))attempted.add(name)})
     worker.once('error',()=>{})
     worker.once('exit',()=>{running=false;resolve()})
     worker.unref()
   }catch{running=false;resolve()}
 })
 return {ready,finish(at=Date.now()){
   // A scan still running already owns these paths. Never race it at exit.
   if(!running)collect(at,attempted)
 }}
}
const {isMainThread,workerData,parentPort}=require('node:worker_threads')
if(!isMainThread&&require.main===module&&workerData?.paneMaintenance===1){
 collect(workerData.now,new Set(),name=>parentPort.postMessage(name))
}
function lease(kind='suite'){
 const name='pane-'+kind+'-'+randomUUID()
 if(!prefix.test(name))throw Error('Invalid workspace kind')
 ensure(root)
 const dir=path.join(root,name)
 fs.mkdirSync(dir,{mode:0o700})
 const marker={schema:'pane-work-1',name,pid:process.pid,created:Date.now(),identity:identity(dir)}
 fs.writeFileSync(path.join(dir,'.pane-owner'),JSON.stringify(marker),{flag:'wx',mode:0o600})
 let closed=false
 const dispose=()=>{
   if(closed)return false
   closed=true
   try{
     if(JSON.stringify(owner(dir))!==JSON.stringify(marker)||!purge(dir,false))throw Error()
     return true
   }catch{report('cleanup');return false}
 }
 return {dir,dispose,env:{...process.env,TMP:dir,TEMP:dir,TMPDIR:dir}}
}
async function using(kind,fn){
 const work=lease(kind)
 try{return await fn(work)}
 catch(error){report(error.name==='AbortError'?'cancel':work.phase||kind);throw error}
 finally{work.dispose()}
}
// The parent survives process.exit, uncaught exceptions and open SQLite handles.
function supervise(file,self=false){
 const child=process.env.PANE_WORK_CHILD
 if(child===file){
   const data=owner(os.tmpdir())
   if(data.pid!==process.ppid)throw Error('Invalid workspace parent')
   return false
 }
 const work=lease(self?'test':'suite')
 let code=1
 try{
   const args=self?[...(process.defaultApp?[path.dirname(__dirname)]:[]),'--pane-self-test']:[file,...process.argv.slice(2)]
   const result=spawnSync(process.execPath,args,{stdio:'inherit',windowsHide:true,env:{...work.env,PANE_WORK_CHILD:file},timeout:self?60000:300000})
   code=result.status??1
   if(code)report(self?'self-test':'test')
 }finally{
   if(!work.dispose()&&!code)code=1
   process.exitCode=code
 }
 return true
}
module.exports={lease,using,collect,maintenance,report,supervise,root,logs}
