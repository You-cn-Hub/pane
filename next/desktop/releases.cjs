'use strict'
const path=require('node:path'),fs=require('node:fs/promises')
const {createHash}=require('node:crypto')
const {execFile,spawn}=require('node:child_process')
const repo='https://github.com/You-cn-Hub/pane'
const api='https://api.github.com/repos/You-cn-Hub/pane/releases'
const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
const run=require('node:util').promisify(execFile)
function compare(a,b){
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i]
 return 0
}
function catalog(rows,version){
 const current=/^0\.(\d+)\.(\d+)-preview\.(\d+)$/.exec(version)
 if(!current||!Array.isArray(rows))throw Error('无法识别版本格式')
 let stable,preview
 for(const r of rows){
   if(r.draft||r.html_url!==repo+'/releases/tag/'+r.tag_name)continue
   const tag=r.tag_name
   const s=/^v(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/.exec(tag)
   if(s&&!r.prerelease){
     const nums=s.slice(1).map(Number)
     if(!stable||compare(nums,stable.nums)>0)stable={tag,nums,url:r.html_url}
   }
   const p=/^next-p(2)\.(\d{1,5})-preview\.(\d{1,5})$/.exec(tag)
   if(!p||!r.prerelease)continue
   const nums=p.slice(1).map(Number)
   if(preview&&compare(nums,preview.nums)<=0)continue
   const label='P2.'+nums[1],name='Pane-Next-'+label+'-win-x64.zip'
   const url=repo+'/releases/download/'+tag+'/'+name
   function assetFor(filename){
     const matches=Array.isArray(r.assets)?r.assets.filter(a=>a?.name===filename):[]
     if(matches.length!==1)return null
     const a=matches[0]
     if(a.browser_download_url!==repo+'/releases/download/'+tag+'/'+filename||a.state!=='uploaded'||
       !Number.isSafeInteger(a.size)||a.size<=0||a.size>350*1024*1024||typeof a.digest!=='string'||!/^sha256:[0-9a-f]{64}$/.test(a.digest))return null
     return {size:a.size,hash:a.digest.slice(7)}
   }
   const installerName=name.replace(/zip$/,'msi')
   preview={tag,nums,label,url,version:'0.2.'+nums[1]+'-preview.'+nums[2],
     newer:compare(nums,current.slice(1).map(Number))>0,asset:assetFor(name),installer:assetFor(installerName),installerName}
 }
 return {stable,preview}
}
async function matchInstaller(file,p,signal){
 signal.throwIfAborted()
 if(!path.isAbsolute(file)||path.basename(file)!==p.installerName||
    (process.platform==='win32'&&!/^[A-Za-z]:\\/.test(file)))return false
 const first=await fs.lstat(file,{bigint:true})
 if(!first.isFile()||first.nlink!==1n||first.size!==BigInt(p.installer.size))return false
 if(path.relative(file,await fs.realpath(file))!=='')return false
 const identical=s=>s.dev===first.dev&&s.ino===first.ino&&s.size===first.size&&s.mtimeNs===first.mtimeNs&&s.ctimeNs===first.ctimeNs&&s.nlink===1n&&s.isFile()
 const handle=await fs.open(file,'r')
 try{
   if(!identical(await handle.stat({bigint:true})))return false
   const hash=createHash('sha256'),buf=Buffer.alloc(1024*1024)
   let left=p.installer.size
   while(left){
     signal.throwIfAborted()
     const {bytesRead}=await handle.read(buf,0,Math.min(left,buf.length))
     if(!bytesRead)return false
     hash.update(buf.subarray(0,bytesRead))
     left-=bytesRead
   }
   signal.throwIfAborted()
   return hash.digest('hex')===p.installer.hash&&identical(await handle.stat({bigint:true}))&&identical(await fs.lstat(file,{bigint:true}))
 }finally{await handle.close()}
}
async function offerInstaller(p,detail,ask,open,signal,pick){
 if(!p?.newer||signal.aborted||!/^next-p2\.\d{1,5}-preview\.\d{1,5}$/.test(p.tag))return
 if(!p.installer){
   await ask({message:'新版没有可核验的 Windows x64 安装包',detail:detail+'\n保留当前安装，不使用便携版替换。'})
   return
 }
 const {response}=await ask({message:'发现安装版 '+p.label,detail:detail+'\n'+p.installerName+' · '+Math.ceil(p.installer.size/1048576)+' MB\nGitHub SHA-256 · '+p.installer.hash+
   '\n请核对下载摘要。可打开发布页或选择原名 MSI 核验，不上传或运行。新版本使用独立资料目录。',
   buttons:['稍后','打开发布页','忽略此版','核验已下载的 MSI'],defaultId:0,cancelId:0})
 if(signal.aborted)return
 if(response===3){
   const file=await pick()
   if(!file||signal.aborted)return
   let ok=false
   try{ok=await matchInstaller(file,p,signal)}catch{}
   if(!signal.aborted)await ask({type:ok?'info':'warning',
     message:ok?'所选 MSI 与 GitHub 摘要一致':'未通过核验，请勿运行',
     detail:ok?p.installerName+'\nSHA-256 · '+p.installer.hash+'\n只核对了当前文件内容，未验证签名或安装。':
       '请检查文件名、大小、下载完整性及本机文件权限。没有修改任何文件。'})
   return
 }
 if(response===1)await open(repo+'/releases/tag/'+p.tag)
 return response
}
async function check(signal,etag=''){
 const headers={'User-Agent':'Pane-Next'}
 if(/^(?:W\/)?"[a-f0-9]{1,128}"$/i.test(etag))headers['If-None-Match']=etag
 const reply=await fetch(api+'?per_page=100',{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(18000)]),headers})
 if(reply.status===304&&headers['If-None-Match'])return {etag}
 if([403,429].includes(reply.status)){
   const err=Error('GitHub 暂时限制访问，请稍后重试')
   err.retryMs=Math.max(3600000,Number(reply.headers.get('retry-after'))*1000||0,
     Number(reply.headers.get('x-ratelimit-reset'))*1000-Date.now()||0)
   throw err
 }
 if(!reply.ok)throw Error('GitHub 返回 '+reply.status)
 return {...catalog(await reply.json(),require('../package.json').version),etag:reply.headers.get('etag')}
}
async function download(p,file,signal){
 const timed=AbortSignal.any([signal,AbortSignal.timeout(240000)])
 let url=p.url
 for(let i=0;i<4;i++){
   const res=await fetch(url,{redirect:'manual',signal:timed})
   if([301,302,303,307,308].includes(res.status)){
     await res.body?.cancel()
     const dest=new URL(res.headers.get('location'),url)
     if(dest.origin!=='https://release-assets.githubusercontent.com'||dest.username||dest.password)throw Error('下载跳转地址不可信')
     url=dest.href;continue
   }
   if(res.status!==200)throw Error('下载失败，GitHub 返回 '+res.status)
   const hash=createHash('sha256'),out=await fs.open(file,'wx')
   let size=0
   try{
     for await(const block of res.body){
       size+=block.length
       if(size>p.asset.size)throw Error('下载大小不符')
       hash.update(block)
       await out.writeFile(block)
     }
   }finally{await out.close()}
   if(size!==p.asset.size||hash.digest('hex')!==p.asset.hash)throw Error('下载不完整或 SHA-256 不匹配')
   return
 }
 throw Error('下载跳转过多')
}
async function command(name){
 const script=await fs.readFile(path.join(__dirname,name+'.ps1'),'utf8')
 return ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')]
}
async function stage(p,parent,signal,choose=async()=>'cancel'){
 if(!p?.newer||!p.asset||process.platform!=='win32'||process.arch!=='x64'||!/^P2[.]\d{1,5}$/.test(p.label))throw Error('缺少可验证的 Windows x64 新版')
 if(!/^[a-z]:\\/i.test(parent)||(await fs.realpath(parent)).toLowerCase()!==parent.toLowerCase())throw Error('请从本机实际目录运行便携版')
 const temp=require('./temp.cjs')
 return temp.using('stage',async work=>{
   const file=path.join(work.dir,'release.zip'),dir=path.join(work.dir,p.label)
   work.phase='download'
   try{await download(p,file,signal)}catch(e){if(e.message?.includes('SHA-256'))work.phase='digest';throw e}
   work.phase='extract'
   signal.throwIfAborted()
   try{
     await run(ps,await command('unpack'),{timeout:120000,windowsHide:true,env:{...work.env,PANE_ARCHIVE:file,PANE_STAGE:dir,PANE_HASH:p.asset.hash}})
     const pkg=JSON.parse(await fs.readFile(path.join(dir,'resources/app/package.json'),'utf8'))
     if(pkg.version!==p.version||pkg.name!=='pane-next'||pkg.main!=='desktop/main.cjs')throw Error()
     await fs.access(path.join(dir,'resources/portable.flag'))
   }catch{throw Error('解包失败，目录、版本或完整性检查未通过')}
   signal.throwIfAborted()
   try{
     work.phase='self-test'
     // Old releases create profiles under TEMP. Keep even those under this lease.
     await run(path.join(dir,'Pane-Next.exe'),['--pane-self-test'],{cwd:dir,timeout:75000,windowsHide:true,
       env:{...work.env,LOCALAPPDATA:work.dir,APPDATA:work.dir,PANE_TEST_LOCALAPPDATA:work.dir}})
     if((await fs.readdir(dir)).some(n=>n.toLowerCase()==='panedata'))throw Error()
   }catch{throw Error('新版启动自检失败，继续使用原版')}
   signal.throwIfAborted()
   work.phase='activation'
   const choice=await choose()
   signal.throwIfAborted()
   if(!['keep','activate'].includes(choice))return {verified:true,choice:'cancel'}
   // Publish only on explicit approval. Recheck the archive before extracting on the target volume.
   const target=path.join(parent,'Pane-'+p.label+'-'+require('node:crypto').randomUUID())
   if(path.resolve(target).toLowerCase().startsWith(temp.root.toLowerCase()+path.sep))throw Error('不可激活临时目录中的程序')
   await run(ps,await command('unpack'),{windowsHide:true,env:{...work.env,PANE_ARCHIVE:file,PANE_STAGE:target,PANE_HASH:p.asset.hash}})
   return {verified:true,choice,dir:target}
 })
}
async function activate(dir,home){
 const args=await command('activate')
 const child=spawn(ps,args,{windowsHide:true,detached:true,stdio:'ignore',
   env:{...process.env,PANE_NEW_DIR:dir,PANE_OLD_DATA:home,PANE_PARENT_ID:String(process.pid)}})
 await require('node:events').once(child,'spawn')
 child.unref()
}
module.exports={offerInstaller,catalog,check,download,stage,command,ps,activate}
