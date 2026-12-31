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
})()
