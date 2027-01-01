'use strict'
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process')
const {createHash}=require('node:crypto'),assert=require('node:assert/strict')
const temp=require('./desktop/temp.cjs')
const {label}=require('./portable.cjs').release(require('./package.json').version)
function digest(file){
 const fd=fs.openSync(file,'r'),hash=createHash('sha256'),buf=Buffer.alloc(1024*1024)
 try{let n;while(n=fs.readSync(fd,buf))hash.update(buf.subarray(0,n))}finally{fs.closeSync(fd)}
 return hash.digest('hex')
}
function files(dir){
 const result={}
 for(const name of fs.readdirSync(dir,{recursive:true})){
   const full=path.join(dir,name),stat=fs.lstatSync(full)
   if(stat.isDirectory())continue
   if(!stat.isFile()||stat.nlink!==1)throw Error('Unsafe payload')
   result[name]=digest(full)
 }
 return result
}
async function main(){
 if(process.platform!=='win32'||process.arch!=='x64'||!process.env.npm_execpath||!process.argv[2])throw Error('Use npm run installer -- <output folder> on Windows x64')
 const out=path.join(fs.realpathSync.native(process.argv[2]),'Pane-Next-'+label+'-win-x64.msi')
 if(fs.existsSync(out))throw Error('Output exists')
 await temp.using('suite',async work=>{
   const cwd=work.dir,env={...work.env,LOCALAPPDATA:cwd,APPDATA:cwd,PANE_TEST_LOCALAPPDATA:cwd}
   const run=(exe,args,settings={})=>cp.execFileSync(exe,args,{windowsHide:true,stdio:'inherit',cwd,env,timeout:300000,...settings})
   const payload=path.join(cwd,'payload'),resources=path.join(payload,'resources')
   run(process.execPath,['portable.cjs',payload],{cwd:__dirname,env:work.env})
   fs.renameSync(path.join(resources,'portable.flag'),path.join(resources,'installed.flag'))
   const manifest=files(payload)
   run('py.exe',['-3.12','-B',path.join(__dirname,'installer.py')])
   const msi=path.join(cwd,'setup.msi'),image=path.join(cwd,'admin')
   fs.mkdirSync(image)
   // Administrative image only. Do not install/register a product on the build host.
   run(path.join(process.env.SystemRoot,'System32','msiexec.exe'),['/a',msi,'/qn','/norestart','TARGETDIR='+image])
   const candidates=fs.readdirSync(image,{recursive:true}).filter(n=>path.basename(n)==='Pane-Next.exe')
   assert.equal(candidates.length,1)
   const exe=path.join(image,candidates[0]),dir=path.dirname(exe)
   assert.deepEqual(files(dir),manifest)
   run(exe,['--pane-self-test'],{cwd:dir})
   assert(!fs.existsSync(path.join(dir,'PaneData')))
   console.log('PASS Windows Installer administrative extraction, '+Object.keys(manifest).length+' SHA-256 comparisons and EXE self-test')
   fs.copyFileSync(msi,out,fs.constants.COPYFILE_EXCL)
   assert.equal(digest(msi),digest(out))
   console.log('Verified '+path.basename(out)+' '+digest(out))
 })
}
if(require.main===module)main().catch(e=>{console.error(e.message.slice(0,300));process.exitCode=1})
