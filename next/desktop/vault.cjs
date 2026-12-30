'use strict'
const fs=require('node:fs').promises,path=require('node:path')
const {randomUUID}=require('node:crypto')
const {allowed}=require('./capture.cjs')
const safeDir=dir=>allowed(path.join(dir,'note.md'))&&!dir.split(/[\\/]/).some(p=>/^node_modules$/i.test(p))
module.exports=function vault(){
 let index=new Map()
 async function scan(root){
   if(!path.isAbsolute(root)||!safeDir(root)||root===path.parse(root).root)throw Error('请选择本机可编辑的笔记目录')
   const queue=[root],next=new Map(),rows=[]
   let partial=false,seen=0
   search:for(const dir of queue){
     try{
       if((await fs.lstat(dir)).isSymbolicLink()||(await fs.realpath(dir)).toLowerCase()!==dir.toLowerCase())throw Error()
       for await(const entry of await fs.opendir(dir)){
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
     }catch{
       if(dir===root)throw Error('无法读取目录，请避开链接或无权限位置')
       partial=true
     }
   }
   const order=new Intl.Collator('zh-CN',{numeric:true})
   rows.sort((a,b)=>order.compare(a.name,b.name))
   index=next
   return {label:path.basename(root),rows,partial}
 }
 function resolve(id){
   if(!index.has(id))throw Error('笔记选择已失效，请重新选库')
   return index.get(id)
 }
 return {scan,resolve}
}
