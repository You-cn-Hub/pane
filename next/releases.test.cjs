if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict')
const {catalog,stage,download}=require('./desktop/releases.cjs')
const repo='https://github.com/You-cn-Hub/pane',name='Pane-Next-P2.100-win-x64.zip'
const row=tag=>({tag_name:tag,html_url:repo+'/releases/tag/'+tag,prerelease:tag.startsWith('next-')})
const preview=row('next-p2.100-preview.1'),stable=row('v1.1.0')
const asset={name,state:'uploaded',size:32,digest:'sha256:'+'a'.repeat(64),browser_download_url:repo+'/releases/download/'+preview.tag_name+'/'+name}
const version='0.2.99-preview.2'
const evaluate=assets=>catalog([{...preview,assets},row('next-p2.99-preview.3'),stable,{...row('next-p2.110-preview.1'),draft:true}],version)
const {preview:p,stable:s}=evaluate([asset])
assert.equal(s.tag,stable.tag_name)
assert.equal(p.newer,true)
assert.equal(p.asset.hash,'a'.repeat(64))
assert.equal(catalog([preview],p.version).preview.newer,false)
assert.equal(catalog([stable],version).preview,undefined)
for(const list of [[asset,asset],[],...[{size:-1},{digest:null},{state:'new'},{name:'source.zip'},{browser_download_url:'https://example.org/file'}].map(r=>[{...asset,...r}])]){
 assert.equal(evaluate(list).preview.asset,null)
}
console.log('PASS separate preview and stable releases, numeric sorting, asset identity and digest policy')
;(async()=>{
 await assert.rejects(stage({...p,newer:false},'.',new AbortController().signal))
 const {offerInstaller}=require('./desktop/releases.cjs')
 const msi={...asset,name:name.replace('.zip','.msi'),browser_download_url:asset.browser_download_url.replace('.zip','.msi')}
 const setup=evaluate([msi]).preview
 assert(!setup.asset&&setup.installer.hash===p.asset.hash)
 for(const bad of [[msi,{...msi,digest:null}],[{...msi,browser_download_url:asset.browser_download_url}],[asset]])
   assert.equal(evaluate(bad).preview.installer,null)
 const opened=[],askLog=[],job=new AbortController()
 const offer=(candidate,response)=>offerInstaller(candidate,'test',async options=>{askLog.push(options);return {response}},url=>opened.push(url),job.signal)
 await offer(p,1)
 assert.match(askLog.at(-1).message,/没有可核验/)
 await offer(setup,0)
 await offer(setup,2)
 assert.equal(opened.length,0)
 await offer(setup,1)
 assert(askLog.at(-1).detail.includes(msi.name)&&askLog.at(-1).detail.includes(p.asset.hash))
 await offerInstaller(setup,'',async()=>{job.abort();return {response:1}},url=>opened.push(url),job.signal)
 assert.deepEqual(opened,[preview.html_url])
 console.log('PASS installed preview checks MSI identity, missing asset and explicit release page consent')
 const original=global.fetch
 try{
   global.fetch=async()=>new Response('',{status:302,headers:{Location:'https://example.org'}})
   await assert.rejects(download(p,'unused',new AbortController().signal),/不可信/)
 }finally{global.fetch=original}
 console.log('PASS downgrade and cross-origin redirect rejected')
 const watch=require('./desktop/update-watch.cjs')
 const fs=require('node:fs'),path=require('node:path')
 const temp=()=>fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pane-release-watch-'))
 {
   const bytes=Buffer.alloc(1024*1024+19,42)
   const digest='sha256:'+require('node:crypto').createHash('sha256').update(bytes).digest('hex')
   const candidate=evaluate([{...msi,size:bytes.length,digest}]).preview
   const file=path.join(temp(),msi.name)
   const verify=async selected=>{
     const seen=[]
     await offerInstaller(candidate,'',async options=>{seen.push(options);return {response:3}},
       ()=>assert.fail('no browser'),new AbortController().signal,async()=>selected)
     return seen
   }
   assert.equal((await verify(null)).length,1)
   fs.writeFileSync(file,bytes)
   assert.match((await verify(file))[1].message,/摘要一致/)
   assert.deepEqual(fs.readFileSync(file),bytes)
   bytes[0]++
   fs.writeFileSync(file,bytes)
   assert.match((await verify(file))[1].message,/未通过/)
   fs.truncateSync(file,12)
   assert.match((await verify(file))[1].message,/未通过/)
   assert.match((await verify(file+'.zip'))[1].message,/未通过/)
   console.log('PASS user-selected MSI read-only checks, chunked digest, cancel, wrong file and corruption')
 }
 const dir=temp(),hour=3600000
 let time=0,calls=0,shown=0,choice=0,blocked=false,info={preview:p,etag:'"1234"'}
 const opts={now:()=>time,busy:()=>blocked,check:async()=>{calls++;return info},
   offer:async r=>{shown++;w.record(r.preview.tag,choice)}}
 let w=watch(dir,opts)
 await Promise.all([w.tick(),w.tick()])
 assert.deepEqual([calls,shown],[1,1])
 w=watch(dir,opts)
 time+=12*hour;await w.tick();assert.equal(shown,1)
 time+=12*hour;await w.tick();assert.equal(shown,2)
 time+=48*hour;await w.tick();assert.equal(shown,2)
 info={preview:{...p,tag:'next-p2.101-preview.1'}}
 choice=2;time+=12*hour;await w.tick();assert.equal(shown,3)
 w=watch(dir,opts)
 time+=48*hour;await w.tick();assert.equal(shown,3)
 w.enable(false);w=watch(dir,opts);assert.equal(w.enabled,false)
 const before=calls
 time+=48*hour;await w.tick();w.enable(true);blocked=true;await w.tick()
 assert.equal(calls,before)
 console.log('PASS delayed reminder once, ignore release, busy gate, duplicate checks and persistent opt-out')
 blocked=false
 for(const candidate of [catalog([preview],p.version),catalog([preview],'0.2.101-preview.1'),evaluate([]),{etag:'"1234"'}]){
   info=candidate
   await watch(temp(),opts).tick()
 }
 assert.equal(shown,3)
 {
   const folder=temp()
   let current=p,reads=0,offers=0
   const config={installed:true,now:()=>time,busy:()=>false,
     check:async()=>{reads++;return {preview:current}},
     offer:async candidate=>{assert.equal(candidate.preview,setup);offers++}}
   watch(folder,opts).enable(true)
   let monitor=watch(folder,config)
   assert.equal(monitor.enabled,false)
   await monitor.tick()
   assert.equal(reads,0)
   monitor.enable(true)
   await monitor.tick()
   assert.deepEqual([reads,offers],[1,0])
   time+=12*hour
   current=setup
   monitor=watch(folder,config)
   await Promise.all([monitor.tick(),monitor.tick()])
   assert.deepEqual([reads,offers],[2,1])
   monitor.record(setup.tag,2)
   time+=24*hour
   await watch(folder,config).tick()
   assert.equal(offers,1)
   monitor.enable(false)
   assert(!watch(folder,config).enabled)
   assert(watch(folder,opts).enabled)
   console.log('PASS installer watcher opt-in, persisted independent channel and MSI-only reminders')
 }
 let attempts=0
 const failing=watch(temp(),{...opts,check:async()=>{
   attempts++;throw Object.assign(Error(),{retryMs:attempts===1?0:4*hour})
 }})
 await failing.tick();await failing.tick();assert.equal(attempts,1)
 time+=hour;await failing.tick()
 time+=3*hour;await failing.tick();assert.equal(attempts,2)
 time+=hour;await failing.tick();assert.equal(attempts,3)
 console.log('PASS offline and rate-limit backoff, older, same, missing asset and unchanged feeds silent')
 try{
   global.fetch=async(url,{headers})=>{
     assert.equal(headers['If-None-Match'],'W/"abcd"')
     return new Response(null,{status:304})
   }
   const check=require('./desktop/releases.cjs').check
   assert.deepEqual(await check(new AbortController().signal,'W/"abcd"'),{etag:'W/"abcd"'})
   global.fetch=async()=>new Response('',{status:429,headers:{'retry-after':'7200'}})
   await assert.rejects(check(new AbortController().signal),e=>e.retryMs===7200000)
 }finally{global.fetch=original}
 console.log('PASS GitHub ETag and Retry-After honored')
})()
