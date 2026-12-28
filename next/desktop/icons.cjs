const path=require('node:path'),fs=require('node:fs'),{execFile}=require('node:child_process')
function createExtractor(run=execFile){
 const queue=[],pending=new Map()
 let running=0,timer
 function flush(){
   timer=null
   while(queue.length&&running<2){
     const batch=queue.splice(0,48)
     running++
     let closed=false
     function finish(err,out=''){
       if(closed)return
       closed=true
       const lines=String(out).split(/\r?\n/)
       // The helper terminates every complete record with a newline.
       lines.pop()
       batch.forEach(({key,done},i)=>{
         pending.delete(key)
         done(lines[i]?.startsWith('iVBOR')?'data:image/png;base64,'+lines[i]:null)
       })
       running--
       if(queue.length&&!timer)timer=setTimeout(flush,0)
     }
     try{
       const child=run(path.join(__dirname,'IconReader.exe'),[],{windowsHide:true,timeout:12000,maxBuffer:8*1024*1024},finish)
       child.stdin.on('error',()=>{})
       child.stdin.end(batch.map(x=>x.index+':'+Buffer.from(x.file).toString('base64')+'\n').join(''))
     }catch(e){finish(e)}
   }
 }
 return (file,index=0)=>{
   const key=file.toLowerCase()+'|'+index
   if(!pending.has(key)){
     pending.set(key,new Promise(done=>queue.push({key,file,index,done})))
     if(!timer)timer=setTimeout(flush,20)
   }
   return pending.get(key)
 }
}
const extract=createExtractor()
function local(file){return typeof file==='string'&&/^[a-z]:[\\/]/i.test(file)&&!file.includes('"')}
async function read(file,index,nativeImage){
 if(!local(file))return null
 if(/\.(exe|ico|dll|icl)$/i.test(file))return extract(file,index)
 if(!/\.(png|jpe?g)$/i.test(file))return null
 try{
  const stat=await fs.promises.stat(file)
  if(!stat.isFile()||stat.size>8388608)return null
  const image=nativeImage.createFromBuffer(await fs.promises.readFile(file))
  if(!image.isEmpty())return image.resize({width:64,height:64}).toDataURL()
 }catch{}
 return null
}
const EXE_ICON='prefer-exe'
function iconMode(value){
 return value===EXE_ICON?'优先使用 EXE 图标':value?'自定义图片':'自动提取'
}
async function resolve(r,{app,shell,nativeImage}){
 const preferExe=r.customIcon===EXE_ICON
 if(r.customIcon&&!preferExe)return r.customIcon
 if(r.kind==='shell'||r.kind==='store')return require('./windows.cjs').valid(r.kind,r.source)?extract(r.source):null
 const choices=new Map()
 function add(file,index=0){
   if(local(file))choices.set(file.toLowerCase()+'|'+index,[file,index])
 }
 if(!preferExe)try{
  const link=shell.readShortcutLink(r.source)
  const file=(link.icon||'').replace(/%([^%]+)%/g,(m,k)=>process.env[k]||m).replace(/^"|"$/g,'')
  const target=(link.target||'').replace(/%([^%]+)%/g,(m,k)=>process.env[k]||m)
  if(local(target)&&path.normalize(target).toLowerCase()===path.normalize(r.exe).toLowerCase()){
    add(file,Number.isInteger(link.iconIndex)?link.iconIndex:0)
  }
 }catch{}
 add(r.exe)
 const dir=path.dirname(r.exe)
 for(const name of ['resources/icon.png','resources/app.ico','resources/icon.ico',path.parse(r.exe).name+'.ico','app.ico','icon.ico'])add(path.join(dir,name))
 for(const [file,index] of choices.values()){
  if(file!==r.exe&&!fs.existsSync(file))continue
  const src=await read(file,index,nativeImage)
  if(src)return src
 }
 try{
   const img=await app.getFileIcon(r.exe,{size:'normal'})
   return img.isEmpty()?null:img.toDataURL()
 }catch{return null}
}
module.exports={resolve,read,extract,createExtractor,EXE_ICON,iconMode}
