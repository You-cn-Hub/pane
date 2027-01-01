'use strict'
if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {integration,name,parse}=require('./desktop/sendto.cjs')
const marker='--pane-send-to'
const valid=['C:\\folder name\\x.txt','D:\\中文\\b.exe']
assert.deepEqual(parse(['Pane.exe',marker,'--',...valid,...valid]),valid)
for(const value of ['file:///test','\\\\share\\a','--debug','C:\\x\\..\\secret','C:\\z:a','C:/x','C:\\\\x'])
 assert.deepEqual(parse([marker,value]),[])
assert.deepEqual(parse([marker,...Array(129).fill(valid[0])]),[])
assert.deepEqual(parse(valid),[])
console.log('PASS Explorer launch marker, multiple paths, duplicates and rejected arguments')
async function test(){
 const root=require('node:os').tmpdir(),file=path.join(root,name),exe=path.join(root,'demo.exe')
 fs.writeFileSync(exe,'fixture')
 const shell={
   writeShortcutLink:(f,op,spec)=>{fs.writeFileSync(f,JSON.stringify(spec),{flag:'wx'});return true},
   readShortcutLink:f=>JSON.parse(fs.readFileSync(f)),
   trashItem:f=>fs.renameSync(f,path.join(root,'retired'))
 }
 const a=integration(shell,exe,root)
 assert.equal(a.toggle().enabled,false)
 assert(!a.enqueue([exe]))
 assert((await a.toggle(true)).enabled)
 assert(a.enqueue([exe,exe,root]))
 assert.deepEqual(a.take(),[exe])
 assert(a.enqueue([exe]))
 assert.equal((await a.toggle(false)).enabled,false)
 assert.deepEqual(a.take(),[])
 assert.equal(fs.readFileSync(exe,'utf8'),'fixture')
 fs.writeFileSync(file,'unrelated')
 assert(a.toggle().blocked)
 assert.throws(()=>a.toggle(false))
 assert.throws(()=>a.toggle(true))
 assert.equal(fs.readFileSync(file,'utf8'),'unrelated')
 console.log('PASS isolated registration, reference-only queue, revoke and preserve unrelated shortcut')
}
if(process.platform==='win32')test().catch(e=>{console.error(e);process.exitCode=1})
