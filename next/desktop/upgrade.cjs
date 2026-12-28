'use strict'
const fs=require('node:fs'),path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const {Worker,workerData,parentPort,isMainThread}=require('node:worker_threads')
const check=ok=>{if(!ok)throw Error('unsupported')}
function entry(file,folder=false){
 const stat=fs.lstatSync(file,{throwIfNoEntry:false})
 if(!stat)return false
 check(folder?stat.isDirectory():stat.isFile()&&stat.nlink===1&&stat.size<=64*1024*1024)
 return true
}
function read(file,fn){
 if(!entry(file))return null
 // Refuse live journals and WAL mode before opening SQLite, including a WAL
 // database whose shared-memory files do not exist yet.
 for(const suffix of ['-wal','-shm','-journal'])check(!fs.lstatSync(file+suffix,{throwIfNoEntry:false}))
 const header=Buffer.alloc(20),fd=fs.openSync(file,'r')
 try{check(fs.readSync(fd,header)===20&&header[18]===1&&header[19]===1)}finally{fs.closeSync(fd)}
 const db=new DatabaseSync(file,{readOnly:true})
 try{
   db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY')
   const tables=db.prepare('PRAGMA main.table_list').all()
   const fields=name=>{
     const table=tables.find(t=>t.name===name)
     if(!table)return null
     check(table.type==='table')
     const cols=db.prepare('PRAGMA main.table_xinfo('+name+')').all()
     check(cols.every(c=>!c.hidden))
     return new Set(cols.map(c=>c.name))
   }
   const rows=(name,columns)=>{
     const cols=fields(name)
     check(columns.every(key=>cols?.has(key)))
     const result=[]
     let chars=0
     for(const row of db.prepare('SELECT '+columns.join(',')+' FROM main.'+name+' NOT INDEXED LIMIT 10001').iterate()){
       for(const value of Object.values(row)){
         check(value===null||typeof value==='string'||Number.isSafeInteger(value))
         if(typeof value==='string')chars+=value.length
       }
       check(result.length<10000&&chars<=4000000)
       result.push(row)
     }
     return result
   }
   return fn(fields,rows)
 }finally{db.close()}
}
function inventory(root){
 const apps=read(path.join(root,'applications.db'),(fields,rows)=>{
   const cols=fields('apps')
   const options=['favorite','sortKey'].filter(k=>cols?.has(k))
   const items=rows('apps',['id','name','source',...options])
   const groups=fields('collections')?rows('collections',['id','name']):[]
   const links=fields('membership')?rows('membership',['g','a']):[]
   check(items.every(r=>Number.isSafeInteger(r.id)&&[undefined,0,1].includes(r.favorite)&&
     (r.sortKey==null||Number.isSafeInteger(r.sortKey))))
   check(groups.every(r=>Number.isSafeInteger(r.id)))
   check(links.every(r=>Number.isSafeInteger(r.g)&&Number.isSafeInteger(r.a)))
   const ids=new Set(items.map(r=>r.id)),gids=new Set(groups.map(r=>r.id))
   check(ids.size===items.length&&gids.size===groups.length)
   return {items,groups,links:links.length,orphans:links.filter(r=>!ids.has(r.a)||!gids.has(r.g)).length,
     legacy:options.length<2||!fields('collections')||!fields('membership'),
     sorted:items.filter(r=>Number.isSafeInteger(r.sortKey)).length,favorites:items.filter(r=>r.favorite===1).length}
 })
 const dir=path.join(root,'p2-shelf')
 const shelf=entry(dir,true)?read(path.join(dir,'shelf.db'),(fields,rows)=>({
   items:rows('items',['path','state']),pins:fields('pins')?rows('pins',['path']):[]
 })):null
 check(apps||shelf)
 return {apps,shelf}
}
function compare(source,current){
 for(const root of [source,current]){
   check(path.isAbsolute(root)&&!/^[/\\]{2}/.test(root)&&entry(root,true))
   check(path.relative(root,fs.realpathSync.native(root))==='')
 }
 check(path.relative(current,source)!=='')
 const old=inventory(source),local=inventory(current)
 const key=value=>{
   check(typeof value==='string'&&value.trim()&&value.length<=8192)
   return value.trim().toLowerCase()
 }
 function conflicts(incoming,existing,field,label){
   const seen=new Set(existing.map(row=>key(row[field])))
   const names=label?new Set(existing.map(row=>key(row[label]))):null
   let duplicate=0,sameName=0
   for(const row of incoming){
     const id=key(row[field]),name=label&&key(row[label])
     if(seen.has(id))duplicate++
     else if(label&&names.has(name))sameName++
     seen.add(id)
     if(label)names.add(name)
   }
   return {total:incoming.length,current:existing.length,duplicate,sameName}
 }
 const a=old.apps,s=old.shelf
 return {
   apps:a&&{...conflicts(a.items,local.apps?.items||[],'source','name'),legacy:a.legacy,sorted:a.sorted,favorites:a.favorites},
   groups:a&&{...conflicts(a.groups,local.apps?.groups||[],'name'),links:a.links,orphans:a.orphans},
   shelf:s&&{...conflicts(s.items,local.shelf?.items||[],'path'),review:s.items.filter(r=>r.state!=='ready').length},
   pins:s&&conflicts(s.pins,local.shelf?.pins||[],'path')
 }
}
if(!isMainThread&&workerData?.paneUpgrade){
 try{parentPort.postMessage(compare(workerData.source,workerData.current))}
 catch{parentPort.postMessage(null)}
}
module.exports=function inspect(source,current){
 return new Promise((resolve,reject)=>{
   const worker=new Worker(__filename,{workerData:{paneUpgrade:true,source,current},resourceLimits:{maxOldGenerationSizeMb:96}})
   const timer=setTimeout(()=>worker.terminate(),8000)
   const fail=()=>reject(Error('无法检查。请选择其他版本的本地 PaneData，退出旧版后重试。数据库可能忙碌、损坏或格式不支持。'))
   let replied=false
   worker.once('message',value=>{replied=true;value?resolve(value):fail()})
   worker.once('error',fail)
   worker.once('exit',()=>{clearTimeout(timer);if(!replied)fail()})
 })
}
