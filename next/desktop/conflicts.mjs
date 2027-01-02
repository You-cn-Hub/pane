import {basename,join} from 'node:path'
import {lstatSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
const key=name=>process.platform==='win32'?name.toLowerCase():name
export function plan(shelf,target,ids){
 const rows=new Map(shelf.list(ids).map(r=>[r.id,r]))
 const seen=new Map(),conflicts=[],snapshot=[]
 for(const id of new Set(ids)){
   const row=rows.get(id)
   snapshot.push([id,row?.stamp,row?.state,row?.availability])
   if(!row||!['ready','failed'].includes(row.state)||row.availability!=='可用')continue
   const file=basename(row.path),k=key(file),path=join(target,file)
   const current={path:row.path,bytes:row.bytes,time:Number(row.stamp.split('/')[3])/1e6}
   if(!seen.has(k)){
     try{
       const existing=lstatSync(path,{throwIfNoEntry:false,bigint:true})
       if(existing)snapshot.push([file,String(existing.dev),String(existing.ino),String(existing.size),String(existing.mtimeNs),String(existing.ctimeNs)])
       if(existing)seen.set(k,{path,time:Number(existing.mtimeNs)/1e6,
         kind:existing.isSymbolicLink()?'链接':existing.isDirectory()?'目录':existing.isFile()?'文件':'其他项目',
         bytes:existing.isFile()?Number(existing.size):null})
     }catch{ /* Shelf.send records filesystem errors per file. */ }
   }
   if(seen.has(k))conflicts.push({id,current,other:seen.get(k)})
   else seen.set(k,current)
 }
 return {snapshot:JSON.stringify(snapshot),token:randomUUID(),target,ids:[...new Set(ids)],conflicts}
}
