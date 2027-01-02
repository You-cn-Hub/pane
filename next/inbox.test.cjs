'use strict'
if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {create,mail,account}=require('./desktop/inbox.cjs')
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pane-inbox-test-'))
const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).reverse(),decryptString:b=>Buffer.from(b).reverse().toString()}
const a={email:'demo@example.test',host:'mail.example.test',pass:'local-test-only'}
async function test(){
 if(process.platform==='win32'){
   const storage=require('./desktop/inbox.cjs').windowsStorage()
   const folder=fs.mkdtempSync(path.join(dir,'profile-'))
   const old=path.join(folder,'sources.bin'),user=path.join(folder,'sources.user.bin')
   const fixture=safeStorage.encryptString(JSON.stringify({local:true,accounts:[a],read:[]}))
   fs.writeFileSync(old,fixture)
   const wrong={decryptString(){throw Error('profile changed')}}
   const load=legacy=>create({dir:folder,safeStorage:storage,legacy}).action('list')
   assert.equal((await load(wrong)).locked,true)
   assert(!fs.existsSync(user))
   assert.equal((await load(safeStorage)).locked,false)
   assert.deepEqual(fs.readFileSync(old),fixture)
   assert(!fs.readFileSync(user).includes(a.pass))
   const result=await load(wrong)
   assert(result.local&&result.accounts.length===1&&!result.locked)
   fs.writeFileSync(user,'bad')
   assert((await load(safeStorage)).locked)
   assert.equal(fs.readFileSync(user,'utf8'),'bad')
   console.log('PASS Windows user storage survives a profile change and preserves unreadable inputs')
 }
 let localCalls=0,mailCalls=0,fail=false
 const opts={dir,safeStorage,local:async()=>{localCalls++;return [{time:100,key:1,source:'日历',title:'例会'}]},fetchMail:async v=>{
   mailCalls++;if(fail||v.pass!=='local-test-only')throw Error(v.pass)
   return [{time:200,key:2,title:'项目邮件',source:'样例'}]
 }}
 {
   const folder=fs.mkdtempSync(path.join(dir,'save-'))
   const instance=create({dir:folder,safeStorage,local:async()=>[{time:1,key:1,title:'test'}]})
   const row=(await instance.action('local',true)).items[0]
   const file=path.join(folder,'sources.bin'),before=fs.readFileSync(file)
   for(const method of ['fsyncSync','renameSync']){
     const original=fs[method]
     try{
       fs[method]=()=>{throw Error('disk failure')}
       await assert.rejects(instance.action('read',[row.id]),/disk failure/)
     }finally{fs[method]=original}
     assert.deepEqual(fs.readdirSync(folder),['sources.bin'])
     assert.deepEqual(fs.readFileSync(file),before)
     assert(!(await instance.action('list')).items[0].read)
   }
   assert((await instance.action('read',[row.id])).items[0].read)
   console.log('PASS inbox flush and replacement failures leave no staging file or false read')
 }
 {
   const opened=[]
   let failOpen=true
   const testInbox=create({...opts,dir:fs.mkdtempSync(path.join(dir,'launch-')),
     local:async()=>[{key:1,time:1,title:'https://example.test/not-a-route',appId:'Example.Test_abcdefghijklm!App'}],
     fetchMail:async()=>[{key:2,time:2,title:'demo'}],
     launch:async route=>{opened.push(route);if(failOpen)throw Error('blocked')}})
   const local=(await testInbox.action('local',true)).items[0]
   assert(!local.appId)
   await assert.rejects(testInbox.action('open',local.id),/blocked/)
   assert(!(await testInbox.action('list')).items[0].read)
   failOpen=false
   const first=testInbox.action('open',local.id)
   await assert.rejects(testInbox.action('open',local.id))
   assert((await first).items[0].read)
   await testInbox.action('open',local.id)
   const sources=(await testInbox.action('list')).sources
   assert.equal(sources.length,1)
   const id=sources[0].id
   assert(!id.includes('Example'))
   await assert.rejects(testInbox.action('source',{id:'fake',enabled:false}))
   const muted=await testInbox.action('source',{id,enabled:false})
   assert(!muted.items.length&&!muted.sources[0].enabled)
   const calls=opened.length
   await assert.rejects(testInbox.action('open',local.id),/失效/)
   assert.equal(opened.length,calls)
   assert((await testInbox.action('resetSources')).items[0].read)
   console.log('PASS reversible per-source filtering preserves local read state')
   assert.deepEqual(opened[0],{appId:'Example.Test_abcdefghijklm!App'})
   const item=(await testInbox.action('bind',{...a,host:'imap.gmail.com'})).items[0]
   assert((await testInbox.action('open',item.id)).items[0].read)
   assert.deepEqual(opened.at(-1),{host:'imap.gmail.com'})
   await assert.rejects(require('./desktop/inbox.cjs').openSource({host:'imap.gmail.com.invalid'}))
   await assert.rejects(require('./desktop/inbox.cjs').openSource({appId:'file:///bad'}))
   console.log('PASS notification routing by trusted metadata, failure unread, reopen and concurrent guard')
 }
 let service=create(opts)
 await service.refresh()
 assert.equal(localCalls+mailCalls,0)
 await assert.rejects(service.action('bind',{...a,pass:'invalid'}),/未保存/)
 assert(!fs.existsSync(path.join(dir,'sources.bin')))
 assert.throws(()=>account({...a,host:'http://example.test'}))
 console.log('PASS inbox opt-in, host validation and failed login with no saved secret')
 await service.action('local',true)
 const s=await service.action('bind',a)
 assert.equal(s.items.length,2);assert.equal(s.items[0].kind,'mail')
 assert(!JSON.stringify(s).includes(a.pass))
 assert(!fs.readFileSync(path.join(dir,'sources.bin')).includes(a.pass))
 await service.action('read',[s.items[0].id])
 service.close()
 service=create(opts)
 await service.refresh()
 let snapshot=await service.action('list')
 assert(snapshot.items[0].read);assert(!snapshot.items[1].read)
 fail=true
 const error=await service.action('refresh')
 assert.equal(error.items.length,2);assert(error.accounts[0].error)
 const attempts=mailCalls
 await service.refresh()
 assert.equal(mailCalls,attempts)
 console.log('PASS failed account sync backs off without polling at the desktop interval')
 await service.action('remove',s.accounts[0].id)
 assert.equal((await service.action('local',false)).items.length,0)
 console.log('PASS merged feed, secret isolation, local read state, restart, errors, unlink and disable')
 let release
 service=create({...opts,local:()=>new Promise(resolve=>{release=resolve})})
 const job=service.action('local',true)
 await new Promise(r=>setImmediate(r))
 await service.action('local',false);release([{title:'late'}]);await job
 assert.equal((await service.action('list')).items.length,0)
 console.log('PASS an in-flight refresh cannot restore a disabled source')
 let closed=false
 class Client{
   constructor(o){assert(o.secure&&o.tls.rejectUnauthorized);assert.equal(o.port,993);assert.equal(o.logger,false)}
   on(){} async connect(){}
   async mailboxOpen(name,opts){assert.equal(name,'INBOX');assert(opts.readOnly);return {uidValidity:2}}
   async search(q,o){assert(o.uid);assert.deepEqual(q,{seen:false});return Array.from({length:80},(_,i)=>i+1)}
   async fetchAll(ids,q,o){
     assert(o.uid);assert.equal(ids.length,50);assert.equal(ids[0],31)
     assert.deepEqual(q,{uid:true,envelope:true,internalDate:true})
     return [{uid:80,internalDate:new Date(500),envelope:{subject:'样例',from:[{address:'test@example.test'}]}}]
   }
   close(){closed=true}
 }
 assert.equal((await mail(a,Client))[0].title,'样例');assert(closed)
 console.log('PASS IMAP TLS, read-only inbox, bounded unread metadata and disconnect')
}
test().catch(e=>{console.error(e);process.exitCode=1})
