'use strict'
if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
process.env.PANE_TEST_LOCALAPPDATA=os.tmpdir()
const helper=require.resolve('./desktop/temp.cjs')
delete require.cache[helper]
const t=require(helper),release=require('./desktop/releases.cjs')
async function test(){
 const future=Date.now()+25*3600000
 const active=t.lease(),outside=path.join(os.tmpdir(),'other')
 fs.mkdirSync(outside)
 fs.writeFileSync(path.join(outside,'keep'),'untouched')
 const unknown=path.join(t.root,'pane-normal-'+require('node:crypto').randomUUID())
 fs.mkdirSync(unknown)
 function abandoned(){
   return execFileSync(process.execPath,['-e',"process.stdout.write(require('./desktop/temp.cjs').lease().dir)"],{encoding:'utf8',windowsHide:true}).trim()
 }
 const dead=abandoned(),redirect=abandoned(),locked=abandoned()
 let closed=false
 const lock=fs.openSync(path.join(locked,'busy'),'w')
 const link=path.join(redirect,'jump')
 fs.symlinkSync(outside,link,'junction')
 try{
   t.collect()
   assert(fs.existsSync(dead))
   const timer=setInterval(()=>ticks++,15)
   let ticks=0
   const gc=t.maintenance(future)
   try{await gc.ready}finally{clearInterval(timer)}
   if(process.platform==='win32')assert(ticks>0)
   assert(!fs.existsSync(dead))
   if(process.platform==='win32')assert(fs.existsSync(locked))
   if(process.platform==='win32'){
     fs.closeSync(lock);closed=true
     const late=abandoned()
     gc.finish(future)
     assert(!fs.existsSync(late)&&fs.existsSync(locked))
     console.log('PASS background cleanup, no second attempt on locked workspace, late orphan at exit')
   }
   assert(fs.existsSync(redirect)&&fs.existsSync(active.dir)&&fs.existsSync(unknown))
   assert.equal(fs.readFileSync(path.join(outside,'keep'),'utf8'),'untouched')
 }finally{
   if(!closed)fs.closeSync(lock)
   if(fs.lstatSync(link).isSymbolicLink())fs.unlinkSync(link)
   assert(active.dispose())
 }
 console.log('PASS GC retains fresh, running, locked, redirected and unmarked work; expires abandoned lease')
 const oldFetch=global.fetch
 try{
   if(process.platform==='win32'){
     const p={newer:true,label:'P2.80',url:'https://example.invalid/mock',asset:{size:4,hash:'0'.repeat(64)}}
     const stage=signal=>release.stage(p,fs.realpathSync.native(__dirname),signal)
     const before=fs.readdirSync(t.root)
     for(const failure of ['hash','offline','abort','hash','offline']){
       const c=new AbortController()
       global.fetch=async()=>{
         if(failure==='offline')throw Error('no network PRIVATE')
         if(failure==='abort'){c.abort();c.signal.throwIfAborted()}
         return new Response('mock')
       }
       await assert.rejects(stage(c.signal),failure==='hash'?/SHA-256/:failure==='offline'?/no network/:/abort/i)
       assert.deepEqual(fs.readdirSync(t.root),before)
     }
     console.log('PASS bad digest, offline, abort, failure cleanup')
   }else for(let i=0;i<5;i++)t.report('test')
   const files=fs.readdirSync(t.logs)
   assert.equal(files.length,3)
   for(const name of files){
     const body=fs.readFileSync(path.join(t.logs,name),'utf8')
     assert(body.length<128&&!body.includes('PRIVATE'))
     assert.deepEqual(Object.keys(JSON.parse(body)),['code','time'])
   }
   console.log('PASS bounded diagnostics only contain reason code and timestamp')
 }finally{global.fetch=oldFetch}
}
test().catch(err=>{console.error(err);process.exitCode=1})
