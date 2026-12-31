const path=require('node:path')
function valid(file){
 return typeof file==='string'&&/^[a-z]:[\\/]/i.test(file)&&path.win32.basename(file).toLowerCase()==='codex.exe'
}

const fs=require('node:fs/promises')
const run=require('node:util').promisify(require('node:child_process').execFile)
const ps=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
async function powershell(script,signal,file=''){
 const args=['-NoProfile','-NonInteractive','-Command','[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);'+script]
 return (await run(ps,args,{windowsHide:true,signal,timeout:10000,env:{...process.env,PSModulePath:path.join(path.dirname(ps),'Modules'),PANE_CLI:file}})).stdout.trim()
}
async function verify(candidate,signal){
 if(!valid(candidate))return null
 try{
   const file=await fs.realpath(candidate)
   if(!valid(file)||file.includes(':',2)||!(await fs.stat(file)).isFile())return null
   const script="$s=Get-AuthenticodeSignature -LiteralPath $env:PANE_CLI; if($s.Status -eq 'Valid' -and $s.SignerCertificate.GetNameInfo('SimpleName',$false) -in @('OpenAI OpCo, LLC','OpenAI, L.L.C.','OpenAI, Inc.')){'OK'}"
   if(await powershell(script,signal,file)!=='OK')return null
   const {stdout}=await run(file,['--version'],{signal,windowsHide:true,cwd:path.dirname(file),timeout:5000,maxBuffer:4096})
   return /^codex-cli \d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(stdout.trim())?file:null
 }catch{return null}
}
async function discover(signal){
 if(signal.aborted)return null
 const script=String.raw`
 $ErrorActionPreference='SilentlyContinue'
 Get-AppxPackage OpenAI.Codex | ForEach-Object {Join-Path $_.InstallLocation 'app\resources\codex.exe'}
 "$env:ProgramFiles\Codex\codex.exe"
 "$env:LOCALAPPDATA\Programs\Codex\codex.exe"
 Get-Command codex.exe -CommandType Application -All | ForEach-Object {$_.Source}
 Get-ChildItem "$env:APPDATA\npm\node_modules\@openai\codex\node_modules\@openai\codex-win32-x64\vendor\*\codex\codex.exe" | ForEach-Object {$_.FullName}
 exit 0`
 const paths=await powershell(script,signal).catch(()=>'')
 for(const item of [...new Set(paths.split(/\r?\n/))].slice(0,16)){
   if(signal.aborted)return null
   const file=await verify(item,signal)
   if(file)return file
 }
 return null
}

function session(pick,adapter=require('./codex.cjs')){
 let file=null,active=null
 return async action=>{
   if(action==='disconnect'||action==='cancel'){
     active?.abort()
     if(action==='disconnect')file=null
     return {status:file?'cancelled':'offline',connected:!!file}
   }
   if(!['connect','refresh'].includes(action))return {status:'offline',connected:false}
   if(active)return {status:'busy',connected:!!file}
   const request=new AbortController()
   active=request
   try{
     if(action==='connect'){
       file=null
       const selected=await pick(request.signal)
       if(request.signal.aborted||!selected)return {status:'offline',connected:false}
       if(!valid(selected))return {status:'invalid',connected:false}
       file=selected
     }
     if(!file)return {status:'offline',connected:false}
     const result=await adapter.read(file,request.signal)
     if(request.signal.aborted)return {status:'cancelled',connected:!!file}
     if(result.status==='missing')file=null
     return {...result,connected:!!file}
   }catch{return {status:'failed',connected:!!file}}
   finally{active=null}
 }
}
module.exports={session,valid,verify,discover}
