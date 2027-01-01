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
 const original=global.fetch
 try{
   global.fetch=async()=>new Response('',{status:302,headers:{Location:'https://example.org'}})
   await assert.rejects(download(p,'unused',new AbortController().signal),/不可信/)
 }finally{global.fetch=original}
 console.log('PASS downgrade and cross-origin redirect rejected')
 const watch=require('./desktop/update-watch.cjs')
 const fs=require('node:fs'),path=require('node:path')
 const temp=()=>fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pane-release-watch-'))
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
