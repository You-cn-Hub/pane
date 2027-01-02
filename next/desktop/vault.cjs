'use strict'
const fs=require('node:fs').promises,path=require('node:path')
const {randomUUID}=require('node:crypto')
const {allowed}=require('./capture.cjs')
const hints=require('./note-index.cjs')
const fileLimit=1048576n,cacheLimit=32*1024*1024,indexLimit=256*1024*1024
const safeDir=dir=>allowed(path.join(dir,'note.md'))&&!dir.split(/[\\/]/).some(p=>/^node_modules$/i.test(p))
module.exports=function vault(){
 let filters=new Map()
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
   const listing=await enumerate(root,incremental)
   cancel(!incremental)
   if(!incremental)filters.clear()
   return listing.commit()
 }
 async function enumerate(root,incremental,token){
   if(!path.isAbsolute(root)||!safeDir(root)||root===path.parse(root).root)throw Error('请选择本机可编辑的笔记目录')
   const selected=await verify(root,incremental?identity:undefined)
   const queue=[root],next=new Map(),rows=[]
   const directories=new Map()
   let partial=false,seen=0,reused=0
   search:for(const dir of queue){
     if(token!==undefined&&generation!==token)return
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
         if(token!==undefined&&generation!==token)return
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
   return {files:next,commit(){
     identity=selected
     index=next;current=root;cache=directories
     return {label:path.basename(root),rows,partial,reused}
   }}
 }
 function resolve(id){
   if(!index.has(id))throw Error('笔记选择已失效，请重新选库')
   return index.get(id)
 }
 let job
 let generation=0,contents=new Map()
 function cancel(clear=false){
   generation++
   job?.wake?.()
   if(clear)contents.clear()
 }
 const stamp=s=>[s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join('/')
 async function checked(id){
   const file=resolve(id)
   const info=await inspectFile(file)
   if(resolve(id)!==file)throw Error('请重新选库')
   return info
 }
 async function inspectFile(file){
   const s=await fs.lstat(file,{bigint:true})
   if(!allowed(file)||!s.isFile()||s.nlink!==1n||s.isSymbolicLink()||await fs.realpath(file)!==file)throw Error('笔记路径已变化，请刷新')
   await verify(current,identity)
   return {file,s}
 }
 async function read(file,s,version,token){
   const check=()=>{if(generation!==token)throw Error('已取消')}
   check()
   const handle=await fs.open(file,'r')
   try{
     if(stamp(await handle.stat({bigint:true}))!==version)throw Error()
     check()
     const buf=Buffer.alloc(Number(s.size))
     let pos=0
     while(pos<buf.length){
       const {bytesRead}=await handle.read(buf,pos,Math.min(65536,buf.length-pos),pos)
       check()
       if(!bytesRead)throw Error()
       pos+=bytesRead
     }
     if(stamp(await handle.stat({bigint:true}))!==version||buf.includes(0))throw Error()
     check()
     return {version,text:new TextDecoder('utf-8',{fatal:true}).decode(buf).toLowerCase()}
   }finally{await handle.close()}
 }
 function progress(){
   if(!job)return {active:false}
   return {active:true,done:job.done,total:job.total,paused:job.paused}
 }
 function pause(value){
   if(!job||typeof value!=='boolean')return progress()
   job.paused=value
   if(!value)job.wake?.()
   return progress()
 }
 async function build(store,confirm){
   if(!current)throw Error('请先选库')
   if(job)throw Error('已有索引任务')
   const token=++generation
   const expected=store.snapshot()
   if(!await confirm(current)||generation!==token)return {canceled:true}
   await verify(current,identity)
   if(generation!==token)return {canceled:true}
   const listing=await enumerate(current,true,token)
   if(!listing||generation!==token)return {canceled:true}
   job={done:0,total:listing.files.size,paused:false}
   try{return await populate(store,token,listing,expected)}
   finally{job=undefined}
 }
 async function populate(store,token,listing,expected){
   const prior=store.load(expected),next=new Map()
   let bytes=0,reused=0,skipped=0
   for(const target of listing.files.values()){
     while(job.paused&&generation===token)await new Promise(resolve=>{job.wake=resolve})
     if(generation!==token)return {canceled:true}
     try{
       const {file,s}=await inspectFile(target)
       const version=stamp(s),key=hints.key(identity,file,version)
       if(s.size>fileLimit||bytes+Number(s.size)>indexLimit){skipped++;continue}
       bytes+=Number(s.size)
       if(prior.has(key)){next.set(key,prior.get(key));reused++}
       else next.set(key,hints.summarize((await read(file,s,version,token)).text))
     }catch{skipped++}finally{job.done++}
   }
   do{
     while(job.paused&&generation===token)await new Promise(resolve=>{job.wake=resolve})
     if(generation!==token)return {canceled:true}
     await verify(current,identity)
     if(generation!==token)return {canceled:true}
   }while(job.paused)
   if(expected!==null&&reused===prior.size&&reused===next.size){
     if(store.snapshot()!==expected)throw Error('索引已变化，请重新确认')
   }else store.save(next,expected)
   filters=next
   contents.clear()
   return {indexed:next.size,reused,skipped,listing:listing.commit()}
 }
 function discard(){
   cancel(true)
   filters.clear()
 }
 function clear(store,expected){
   store.clear(expected)
   discard()
 }
 // Parallelize only metadata. Body reads and budget accounting stay in directory order.
 async function* candidates(token){
   const ids=Array.from(index.keys())
   const batch=filters.size?8:1
   for(let i=0;i<ids.length&&token===generation;i+=batch){
     const group=ids.slice(i,i+batch)
     const results=await Promise.allSettled(group.map(checked))
     for(const [offset,result] of results.entries()){
       if(token!==generation)return
       yield {id:group[offset],info:result.value}
     }
   }
 }
 async function search(raw){
   if(!current||typeof raw!=='string'||!raw.trim()||raw.length>120)throw Error('请选库并输入 1–120 字的关键词')
   if(job)throw Error('请先完成索引任务')
   const token=++generation,query=raw.trim().toLowerCase()
   const matches=[],next=new Map()
   let skipped=0,bytes=0,ordinary=0,retained=0,reused=0,excluded=0
   for await(const {id,info} of candidates(token)){
     if(token!==generation)return {canceled:true}
     if(!info){skipped++;continue}
     try{
       const {file,s}=info
       const bits=filters.size&&filters.get(hints.key(identity,file,stamp(s)))
       if(bits&&!hints.possible(bits,query)){excluded++;continue}
       if(filters.size){
         // An earlier candidate in this batch may have taken time to read.
         await verify(current,identity)
         if(token!==generation)return {canceled:true}
       }
       const size=Number(s.size)
       // Extra read budget applies only to the exact file versions authorized at build.
       if(s.size>fileLimit||bytes+size>indexLimit||(!bits&&ordinary+size>cacheLimit)){skipped++;continue}
       bytes+=size
       if(!bits)ordinary+=size
       const version=stamp(s)
       let entry=contents.get(file)
       if(entry?.version===version){
         // Batch metadata may predate an edit while another candidate was processed.
         if(filters.size){
           const fresh=await inspectFile(file)
           if(token!==generation)return {canceled:true}
           if(stamp(fresh.s)!==version){skipped++;continue}
         }
         reused++
       }
       else{
         entry=await read(file,s,version,token)
       }
       if(retained+size<=cacheLimit){
         next.set(file,entry)
         retained+=size
       }
       if(entry.text.includes(query))matches.push(id)
     }catch{skipped++}
   }
   if(token!==generation)return {canceled:true}
   contents=next
   return {matches,skipped,reused,excluded,indexed:filters.size}
 }
 return {pause,progress,build,clear,discard,scan,resolve,refresh,search,cancel,checked}
}
