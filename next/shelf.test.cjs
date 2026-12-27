const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const home=fs.realpathSync.native(fs.mkdtempSync(path.join(require('os').tmpdir(),'pane-')))
const app='./desktop/'
const create=require(app+'bridge.cjs'),access=require(app+'access.cjs')
let core=create(home)
async function test(){
 const files=['记事本.lnk','测试文件.txt','软件.exe'].map(f=>path.join(home,f))
 for(const f of files)fs.writeFileSync(f,'fixture')
 const {rows}=await core.request({op:'drop',paths:files})
 assert.deepEqual(rows.map(r=>r.path),files)
 await core.close()
 core=create(home)
 const calls=[]
 const run=(id,ok,locate=false)=>access({id,core,locate,confirm:async detail=>ok&&detail.includes('软件.exe'),shell:{
 readShortcutLink:f=>({target:files[2],args:'test'}),openPath:f=>{calls.push(f);return ''},showItemInFolder:f=>calls.push('定位'+f)}})
 await run(rows[0].id,false)
 assert.equal(calls.length,0)
 for(const r of rows)await run(r.id,true)
 await run(rows[1].id,true,true)
 assert.deepEqual(calls,[...files,'定位'+files[1]])
 fs.appendFileSync(files[0],'changed')
 await assert.rejects(run(rows[0].id,true),/变化/)
 await assert.rejects(run(-1,true),/失效/)
 await core.request({op:'remove',ids:[rows[2].id]})
 await assert.rejects(run(rows[2].id,true),/失效/)
 assert.equal(calls.length,4)
 console.log('PASS: drop, persistence, cancel, shortcut, document, exe, locate, changed, invalid, removed')
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>core.close())
