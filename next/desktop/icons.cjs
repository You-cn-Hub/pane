const path=require('node:path'),fs=require('node:fs'),{execFile}=require('node:child_process')
let queue=[],timer
function extract(file,index=0){
 return new Promise(done=>{
  queue.push({file,index,done})
  if(!timer)timer=setTimeout(flush,20)
 })
}
function flush(){
 const batch=queue;queue=[];timer=null
 const child=execFile(path.join(__dirname,'IconReader.exe'),[],{windowsHide:true,timeout:12000,maxBuffer:8*1024*1024},(err,out)=>{
  const lines=out.split(/\r?\n/)
  batch.forEach(({done},i)=>done(lines[i]?.startsWith('iVBOR')?'data:image/png;base64,'+lines[i]:null))
 })
 child.stdin.on('error',()=>{})
 child.stdin.end(batch.map(x=>x.index+':'+Buffer.from(x.file).toString('base64')+'\n').join(''))
}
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
async function resolve(r,{app,shell,nativeImage}){
 if(r.customIcon)return r.customIcon
 const choices=new Map()
 function add(file,index=0){
   if(local(file))choices.set(file.toLowerCase()+'|'+index,[file,index])
 }
 try{
  const link=shell.readShortcutLink(r.source)
  const file=(link.icon||'').replace(/%([^%]+)%/g,(m,k)=>process.env[k]||m).replace(/^"|"$/g,'')
  add(file,Number.isInteger(link.iconIndex)?link.iconIndex:0)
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
module.exports={resolve,read,extract}
