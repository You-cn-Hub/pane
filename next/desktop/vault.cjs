'use strict'
const fs=require('node:fs').promises,path=require('node:path')
const {randomUUID}=require('node:crypto')
const {allowed}=require('./capture.cjs')
const safeDir=dir=>allowed(path.join(dir,'note.md'))&&!dir.split(/[\\/]/).some(p=>/^node_modules$/i.test(p))
module.exports=function vault(){
 let index=new Map(),current,identity,cache=new Map()
 async function verify(root,expected){
   const st=await fs.lstat(root,{bigint:true})
   const key=[st.dev,st.ino,st.birthtimeNs].join('/')
   if(!st.isDirectory()||!st.ino||await fs.realpath(root)!==root||(expected&&key!==expected))throw Error('目录身份已变化，请重新选库')
   return key
 }
 async function refresh(){
   if(!current)throw Error('请先选择笔记目录')
   return scan(current,true)
 }
 async function scan(root,incremental=false){
   if(!path.isAbsolute(root)||!safeDir(root)||root===path.parse(root).root)throw Error('请选择本机可编辑的笔记目录')
   const selected=await verify(root,incremental?identity:undefined)
   const queue=[root],next=new Map(),rows=[]
   const directories=new Map()
   let partial=false,seen=0,reused=0
   search:for(const dir of queue){
     try{
       await verify(root,selected)
       const st=await fs.lstat(dir,{bigint:true})
       if(!st.isDirectory()||st.isSymbolicLink()||await fs.realpath(dir)!==dir)throw Error()
       const stamp=[st.dev,st.ino,st.mtimeNs,st.ctimeNs].join('/')
       const prior=incremental&&cache.get(dir)
       // Windows can assign the same timestamp to two consecutive directory changes.
       // Always enumerate the selected root. Reuse only settled subdirectory snapshots.
       const cached=dir!==root&&prior?.settled&&prior.stamp===stamp
       const entries=cached?prior.entries:[]
       if(cached)reused++
       for await(const entry of cached?entries:await fs.opendir(dir)){
         if(!cached)entries.push(entry)
         if(++seen>30000){partial=true;break search}
         const file=path.join(dir,entry.name)
         if(entry.isDirectory()&&safeDir(file)){
           if(queue.length<1500)queue.push(file)
           else partial=true
         }
         if(!entry.isFile()||!allowed(file))continue
         if(rows.length>=5000){partial=true;break search}
         const id=randomUUID()
         next.set(id,file)
         rows.push({id,name:path.relative(root,file)})
       }
       directories.set(dir,{stamp,entries,settled:BigInt(Date.now()-100)>st.mtimeNs/1000000n&&BigInt(Date.now()-100)>st.ctimeNs/1000000n})
     }catch{
       if(dir===root)throw Error('无法读取目录，请避开链接或无权限位置')
       partial=true
     }
   }
   const order=new Intl.Collator('zh-CN',{numeric:true})
   rows.sort((a,b)=>order.compare(a.name,b.name))
   await verify(root,selected)
   identity=selected
   cancel(!incremental)
   index=next;current=root;cache=directories
   return {label:path.basename(root),rows,partial,reused}
 }
 function resolve(id){
   if(!index.has(id))throw Error('笔记选择已失效，请重新选库')
   return index.get(id)
 }
 let generation=0,contents=new Map()
 function cancel(clear=false){
   generation++
   if(clear)contents.clear()
 }
 const stamp=s=>[s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join('/')
 async function checked(id){
   const file=resolve(id),s=await fs.lstat(file,{bigint:true})
   if(!allowed(file)||!s.isFile()||s.nlink!==1n||s.isSymbolicLink()||await fs.realpath(file)!==file)throw Error('笔记路径已变化，请刷新')
   await verify(current,identity)
   if(resolve(id)!==file)throw Error('请重新选库')
   return {file,s}
 }
 async function search(raw){
   if(!current||typeof raw!=='string'||!raw.trim()||raw.length>120)throw Error('请选库并输入 1–120 字的关键词')
   const token=++generation,query=raw.trim().toLowerCase()
   const matches=[],next=new Map()
   let skipped=0,bytes=0,reused=0
   for(const id of index.keys()){
     if(token!==generation)return {canceled:true}
     try{
       const {file,s}=await checked(id)
       if(s.size>1048576n||bytes+Number(s.size)>33554432){skipped++;continue}
       bytes+=Number(s.size)
       const version=stamp(s)
       let entry=contents.get(file)
       if(entry?.version===version)reused++
       else{
         const handle=await fs.open(file,'r')
         try{
           if(stamp(await handle.stat({bigint:true}))!==version)throw Error()
           const buf=Buffer.alloc(Number(s.size))
           let pos=0
           while(pos<buf.length){
             const {bytesRead}=await handle.read(buf,pos,buf.length-pos,pos)
             if(!bytesRead)throw Error()
             pos+=bytesRead
           }
           if(stamp(await handle.stat({bigint:true}))!==version||buf.includes(0))throw Error()
           entry={version,text:new TextDecoder('utf-8',{fatal:true}).decode(buf).toLowerCase()}
         }finally{await handle.close()}
       }
       next.set(file,entry)
       if(entry.text.includes(query))matches.push(id)
     }catch{skipped++}
   }
   if(token!==generation)return {canceled:true}
   contents=next
   return {matches,skipped,reused}
 }
 return {scan,resolve,refresh,search,cancel,checked}
}
