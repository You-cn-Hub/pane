'use strict'
// Offline checks only. Never launch the desktop app or use the OS clipboard.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const temp=require('./desktop/temp.cjs')
const args=process.argv.slice(2)
if(args.length&&!(args.length===3&&args[0]==='--pair'&&path.isAbsolute(args[1])&&/^[0-9a-f]{40}$/.test(args[2])))
 throw Error('Usage: node handoff.cjs [--pair <absolute directory> <trusted commit SHA>]')
const work=temp.lease('suite')
try{
 const home=work.dir
 const env={HOME:home,USERPROFILE:home,LOCALAPPDATA:home,APPDATA:home,PANE_TEST_LOCALAPPDATA:home,TEMP:home,TMP:home,TMPDIR:home}
 for(const key of ['PATH','SystemRoot','WINDIR','PATHEXT','ComSpec','SystemDrive'])
   if(process.env[key])env[key]=process.env[key]
 const root=path.join(home,'Pane','tmp')
 const run=(file,...params)=>{
   execFileSync(process.execPath,[file,...params],{cwd:__dirname,env,stdio:'inherit',timeout:180000})
   assert.deepEqual(fs.existsSync(root)?fs.readdirSync(root):[],[],'Unexpected temporary files after '+file)
 }
 run('tools.test.cjs')
 const tool=require('./desktop/tools-worker.js')
 const exact='x'.repeat(65532)+'😀',over='x'+exact
 assert.equal(Buffer.byteLength(exact),65536)
 assert.equal(tool('unique',exact).output,exact)
 assert.throws(()=>tool('unique',over))
 console.log('PASS offline tool function 65536/65537 UTF-8 bytes, no clipboard')
 run('quota.test.cjs')
 run('preview.test.cjs')
 if(args.length)run('preview-pair.cjs',args[1],args[2])
 else console.log('SKIP real ZIP/MSI, synthetic pair only')
 console.log('SKIP packaged Electron Worker and system clipboard')
}finally{
 assert(work.dispose()&&!fs.existsSync(work.dir),'Handoff workspace cleanup failed')
}
console.log('PASS isolated handoff workspace removed')
