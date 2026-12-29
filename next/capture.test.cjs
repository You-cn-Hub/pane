const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const capture=require('./desktop/capture.cjs')
;(async()=>{
 const home=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'Pane note ')))
 const note=path.join(home,'测试 笔记.md'),old='保留原文\r\n'
 fs.writeFileSync(note,old)
 const yes=()=>true
 assert((await capture(note,'文字',()=>false)).canceled)
 assert.equal(fs.readdirSync(home).length,1)
 const {backup}=await capture(note,'文字\n第二行',yes)
 assert.equal(fs.readFileSync(note,'utf8'),old+'\r\n文字\r\n第二行\r\n')
 assert.equal(fs.readFileSync(path.join(home,backup),'utf8'),old)
 await assert.rejects(capture(note,'文字\n第二行',yes),/重复/)
 await assert.rejects(capture(note,'并发',()=>{fs.appendFileSync(note,'用户修改');return true}),/变动/)
 assert(fs.readFileSync(note,'utf8').endsWith('用户修改'))
 await assert.rejects(capture(path.join(home,'AGENTS.md'),'test',yes),/可编辑/)
 await assert.rejects(capture(note,' ',yes))
 console.log('PASS explicit note append, cancel, UTF-8, CRLF, backup, duplicate and changed file')
})()
