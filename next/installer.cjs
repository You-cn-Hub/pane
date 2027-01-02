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
const {pair,names}=require('./preview-pair.cjs')
function comparePayloads(portable,installed){
 const expected={...portable},flag=path.join('resources','portable.flag'),target=path.join('resources','installed.flag')
 assert(Object.hasOwn(expected,flag)&&!Object.hasOwn(expected,target),'Invalid portable flags')
 expected[target]=expected[flag]
 delete expected[flag]
 assert.deepEqual(installed,expected)
}
function publishPair(stage,dest,sha){
 pair(stage,sha,true)
 fs.mkdirSync(dest)
 for(const file of [...names,'SHA256SUMS.txt','build.json']){
   fs.copyFileSync(path.join(stage,file),path.join(dest,file),fs.constants.COPYFILE_EXCL)
 }
 return pair(dest,sha)
}
module.exports={files,comparePayloads,publishPair}
async function main(){
 if(process.platform!=='win32'||process.arch!=='x64'||!process.env.npm_execpath||!process.argv[2])throw Error('Use npm run installer -- <output folder> on Windows x64')
 const dual=process.argv[2]==='--pair'
 const out=dual?path.resolve(process.argv[3]||'.'):path.join(fs.realpathSync.native(process.argv[2]),'Pane-Next-'+label+'-win-x64.msi')
 const git=(...args)=>cp.execFileSync('git',args,{cwd:__dirname,encoding:'utf8'}).trim()
 const sha=dual?git('rev-parse','HEAD'):null
 if(dual)assert.equal(git('status','--porcelain'),'','Use a clean checkout')
 if(fs.existsSync(out))throw Error('Output exists')
 await temp.using('suite',async work=>{
   const cwd=work.dir,env={...work.env,LOCALAPPDATA:cwd,APPDATA:cwd,PANE_TEST_LOCALAPPDATA:cwd}
   const run=(exe,args,settings={})=>cp.execFileSync(exe,args,{windowsHide:true,stdio:'inherit',cwd,env,timeout:300000,...settings})
   const payload=path.join(cwd,'payload'),resources=path.join(payload,'resources')
   run(process.execPath,['portable.cjs',payload],{cwd:__dirname,env:work.env})
   const stage=path.join(cwd,'pair')
   const py=(...args)=>process.env.pythonLocation&&process.env.GITHUB_ACTIONS==='true'
     ?run(path.join(process.env.pythonLocation,'python.exe'),['-B',...args])
     :run('py.exe',['-3.12','-B',...args])
   let portable
   if(dual){
     fs.mkdirSync(stage)
     portable=files(payload)
     py(path.join(__dirname,'preview_zip.py'),'pack',payload,path.join(stage,names[0]))
   }
   fs.renameSync(path.join(resources,'portable.flag'),path.join(resources,'installed.flag'))
   const manifest=files(payload)
   if(dual)comparePayloads(portable,manifest)
   py(path.join(__dirname,'installer.py'))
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
   if(dual){
     assert.equal(git('rev-parse','HEAD'),sha)
     assert.equal(git('status','--porcelain'),'','Checkout changed during build')
     fs.copyFileSync(msi,path.join(stage,names[1]),fs.constants.COPYFILE_EXCL)
     assert.equal(digest(msi),digest(path.join(stage,names[1])))
     console.log('Verified preview pair',publishPair(stage,out,sha))
     return
   }
   fs.copyFileSync(msi,out,fs.constants.COPYFILE_EXCL)
   assert.equal(digest(msi),digest(out))
   console.log('Verified '+path.basename(out)+' '+digest(out))
 })
}
if(require.main===module)main().catch(e=>{console.error(e.message.slice(0,300));process.exitCode=1})
