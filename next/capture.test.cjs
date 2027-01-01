if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const capture=require('./desktop/capture.cjs')
{
 const src=fs.readFileSync('desktop/renderer.js','utf8')
 const draftNote={value:'draft',setRangeText(t){this.value+=t},focus(){},oninput(){}}
 const noteBox={open:true},status={}
 const add=require('node:vm').runInNewContext(src.slice(src.indexOf('function appendClip('),src.indexOf("noteBox.addEventListener('note-clip'"))+';appendClip',{URL,draftNote,noteBox,busy:false,$:()=>status})
 for(const text of ['javascript:alert(1)','file:///C:/','https://user:pass@example.com','https://one.test https://two.test'])add({text,link:true})
 assert.equal(draftNote.value,'draft')
 add({text:'https://example.test/a?q=secret#abc',link:true})
 assert.equal(draftNote.value,'draft\n<https://example.test/a>')
 add({text:'x'.repeat(4000)})
 assert.match(status.textContent,/4000/)
 for(let i=0;i<2;i++)add({text:'one\r\ntwo'})
 noteBox.open=false
 add({text:'late'})
 assert.equal(draftNote.value,'draft\n<https://example.test/a>\none\ntwo')
 console.log('PASS manual capture preserves draft, drops query and fragment, rejects credentials, duplicates and late updates')
}
;(async()=>{
 const source=fs.readFileSync('desktop/preload.cjs','utf8')
 const node=()=>({events:{},addEventListener(name,fn){this.events[name]=fn}})
 const elements=Object.fromEntries(['noteBox','noteDraft','noteStatus','clipLink','clipText'].map(id=>[id,node()]))
 const win=node(),calls=[],messages=[]
 elements.noteBox.open=true
 elements.noteBox.dispatchEvent=e=>messages.push(e.detail)
 require('node:vm').runInNewContext(source.slice(source.indexOf("window.addEventListener('DOMContentLoaded'"),source.indexOf('const call=')),{
   window:win,document:{getElementById:id=>elements[id],hasFocus:()=>true},
   ipcRenderer:{invoke:()=>new Promise(resolve=>calls.push(resolve))},
   CustomEvent:class{constructor(type,data){this.detail=JSON.parse(data.detail)}}
 })
 win.events.DOMContentLoaded()
 const paste=(trusted=true)=>elements.clipText.events.click({isTrusted:trusted,currentTarget:elements.clipText})
 await paste(false)
 assert.equal(calls.length,0)
 for(const invalidate of [win.events.blur,elements.noteDraft.events.input,elements.noteBox.events.close]){
   const pending=paste()
   invalidate()
   calls.shift()({text:'stale'})
   await pending
 }
 assert.equal(messages.length,0)
 const first=paste(),second=paste()
 calls.shift()({text:'late'})
 calls.shift()({text:'latest'})
 await Promise.all([first,second])
 assert.deepEqual(messages.map(m=>m.text),['latest'])
 console.log('PASS clipboard draft rejects synthetic clicks, intervening edits, focus switches and late replies')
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
;(async()=>{
 const home=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'preview-')))
 const note=path.join(home,'核对.md')
 for(const old of ['','原文','保密\r\n','旧文\n']){
   fs.writeFileSync(note,old)
   const nl=old.includes('\r')?'\r\n':'\n'
   const append=(old?old.endsWith('\n')?nl:nl+nl:'')+'追加'+nl+'第二行😀'+nl
   const draft='追加\n第二行😀'
   const verify=(file,text,backup,preview)=>{
     assert.equal(file,note)
     assert.equal(text,draft)
     assert(preview.includes(backup)&&preview.includes('新增 '+Buffer.byteLength(append)+' 字节'))
     assert(preview.endsWith('\n'+append))
     assert(!preview.includes('保密'))
     assert.equal(fs.readFileSync(file,'utf8'),old)
     assert(!fs.existsSync(path.join(home,backup)))
   }
   assert((await capture(note,draft,(...args)=>{verify(...args);return 1})).canceled)
   const result=await capture(note,draft,(...args)=>{verify(...args);return true})
   assert.equal(fs.readFileSync(note,'utf8'),old+append)
   assert.equal(fs.readFileSync(path.join(home,result.backup),'utf8'),old)
 }
 const expected=fs.lstatSync(note,{bigint:true})
 fs.renameSync(note,note+'.old')
 fs.writeFileSync(note,'replacement')
 await assert.rejects(capture(note,'test',()=>assert.fail(),expected),/变动/)
 await assert.rejects(capture(note,'\ud800',()=>assert.fail()),/不完整/)
 fs.writeFileSync(note,Buffer.alloc(8*1024*1024,97))
 await assert.rejects(capture(note,'test',()=>assert.fail()),/8 MiB/)
 console.log('PASS exact append preview, explicit true, LF/CRLF, identity, size and malformed text')
})()
