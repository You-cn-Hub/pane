if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const win=process.platform==='win32'
require('./desktop/temp.cjs').using('suite',async work=>{
 const root=path.join(work.dir,'portable'),zip=path.join(work.dir,'test.zip')
 const write=(file,body='fixture')=>{
   const target=path.join(root,file)
   fs.mkdirSync(path.dirname(target),{recursive:true})
   fs.writeFileSync(target,body)
 }
 const python=(...args)=>execFileSync(win?'py.exe':'python3',[...(win?['-3.12']:[]),'-B',...args],{env:work.env,stdio:'pipe',timeout:30000})
 const archive=(mode,output=zip)=>python('preview_zip.py',mode,root,output)
 write('Pane-Next.exe')
 write('resources/app/package.json',JSON.stringify(require('./package.json')))
 write('resources/app/desktop/main.cjs')
 write('resources/portable.flag','')
 write('resources/app/.hidden')
 write('resources/app/中文.txt')
 archive('pack')
 archive('verify')
 assert.throws(()=>archive('pack'))
 write('resources/app/中文.txt','changed')
 assert.throws(()=>archive('verify'))
 write('resources/app/中文.txt')
 write('resources/installed.flag')
 assert.throws(()=>archive('pack',zip+'.bad'))
 fs.unlinkSync(path.join(root,'resources/installed.flag'))
 write('panedata/private')
 assert.throws(()=>archive('pack',zip+'.bad'))
 assert(!fs.existsSync(zip+'.bad'))
 console.log('PASS ZIP roundtrip, hidden files, Unicode, non-overwrite, change, profile and marker checks')
}).catch(e=>{console.error(e);process.exitCode=1})
