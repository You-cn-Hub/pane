'use strict'
const fs=require('node:fs'),path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
// UTF-16 pairs: any exact substring must contain all its pairs. Verify candidates in source.
function pair(text,i){
 const a=text.charCodeAt(i-1),b=text.charCodeAt(i)
 return (Math.imul(a,40503)^Math.imul(b,257)^(a>>>8)^(b>>>8))&16383
}
function summarize(text){
 const bits=Buffer.alloc(2048)
 for(let i=1;i<text.length;i++){
   const n=pair(text,i)
   bits[n>>3]|=1<<(n&7)
 }
 return bits
}
function possible(bits,text){
 for(let i=1;i<text.length;i++){
   const n=pair(text,i)
   if(!(bits[n>>3]&(1<<(n&7))))return false
 }
 return true
}
const key=(identity,file,stamp)=>createHash('sha256').update(JSON.stringify([identity,file,stamp])).digest('hex')
const magic=Buffer.from('PaneNoteIndex-v1\0')
const limit=24*1024*1024
function store(home,storage){
 const file=path.join(home,'note-index-v1.bin')
 function inspect(){
   if(fs.realpathSync.native(home)!==home)throw Error('缓存目录不可用')
   const st=fs.lstatSync(file,{throwIfNoEntry:false})
   if(st&&(!st.isFile()||st.nlink!==1||st.size>limit))throw Error('索引文件异常')
   if(st){
     const fd=fs.openSync(file,'r')
     try{
       const prefix=Buffer.alloc(magic.length)
       if(fs.readSync(fd,prefix)!==prefix.length||!prefix.equals(magic))throw Error('同名文件不是 Pane 索引，未修改')
     }finally{fs.closeSync(fd)}
   }
   return st
 }
 function snapshot(){
   const st=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false})
   return st?[st.dev,st.ino,st.birthtimeNs,st.ctimeNs,st.mtimeNs,st.size,st.nlink].join('/'):null
 }
 function unchanged(expected){
   if(snapshot()!==expected)throw Error('索引已变化，请重新确认')
 }
 function load(expected=snapshot()){
   unchanged(expected)
   if(!storage.isEncryptionAvailable())throw Error('系统加密不可用，未启用索引')
   const st=inspect()
   if(!st)return new Map()
   try{
     const encoded=storage.decryptString(fs.readFileSync(file).subarray(magic.length))
     if(typeof encoded!=='string'||encoded.length>4*Math.ceil(5000*2080/3))throw Error()
     const data=Buffer.from(encoded,'base64')
     if(data.toString('base64')!==encoded)throw Error()
     unchanged(expected)
     if(data.length%2080||data.length>5000*2080)throw Error()
     const result=new Map()
     for(let i=0;i<data.length;i+=2080)result.set(data.toString('hex',i,i+32),data.subarray(i+32,i+2080))
     if(result.size!==data.length/2080)throw Error()
     return result
   }catch{throw Error('无法解密或校验旧索引，请先清除')}
 }
 function save(entries,expected=snapshot()){
   unchanged(expected)
   if(!storage.isEncryptionAvailable())throw Error('系统加密不可用')
   const chunks=[]
   for(const [id,bits] of entries)chunks.push(Buffer.from(id,'hex'),bits)
   const encrypted=Buffer.concat([magic,storage.encryptString(Buffer.concat(chunks).toString('base64'))])
   if(encrypted.length>limit)throw Error('索引超过 24 MiB，未保存')
   inspect()
   const tmp=file+'.'+randomUUID()
   const fd=fs.openSync(tmp,'wx',0o600)
   try{
     try{fs.writeFileSync(fd,encrypted);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
     unchanged(expected)
     if(expected===null)fs.linkSync(tmp,file)
     else fs.renameSync(tmp,file)
   }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
 }
 return {load,save,snapshot,clear(expected=snapshot()){
   unchanged(expected)
   if(inspect()){
     unchanged(expected)
     fs.unlinkSync(file)
   }
 }}
}
module.exports={key,summarize,possible,store}
