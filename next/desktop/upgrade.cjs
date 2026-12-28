'use strict'
const fs=require('node:fs'),path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {DatabaseSync}=require('node:sqlite')
const {Worker,workerData,parentPort,isMainThread}=require('node:worker_threads')
const check=ok=>{if(!ok)throw Error('unsupported')}
function entry(file,folder=false){
 const stat=fs.lstatSync(file,{throwIfNoEntry:false})
 if(!stat)return false
 check(folder?stat.isDirectory():stat.isFile()&&stat.nlink===1&&stat.size<=64*1024*1024)
 return true
}
function read(file,fn,lock){
 if(!entry(file))return null
 // Refuse live journals and WAL mode before opening SQLite, including a WAL
 // database whose shared-memory files do not exist yet.
 for(const suffix of ['-wal','-shm','-journal'])check(!fs.lstatSync(file+suffix,{throwIfNoEntry:false}))
 const header=Buffer.alloc(20),fd=fs.openSync(file,'r')
 if(lock){lock.fd=fd;lock.locks.push(lock)}
 try{check(fs.readSync(fd,header)===20&&header[18]===1&&header[19]===1)}finally{if(!lock)fs.closeSync(fd)}
 const db=new DatabaseSync(file,{readOnly:!lock?.write})
 try{
   db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA foreign_keys=ON')
   if(!lock?.write)db.exec('PRAGMA query_only=ON')
   if(lock){
     db.exec(lock.write?'BEGIN IMMEDIATE':'BEGIN')
     db.prepare('SELECT count(*) FROM sqlite_schema').get()
     const stat=fs.fstatSync(fd),live=fs.lstatSync(file)
     check(live.isFile()&&live.ino===stat.ino&&live.dev===stat.dev&&stat.size<=64*1024*1024)
     const bytes=Buffer.alloc(stat.size)
     check(fs.readSync(fd,bytes,0,bytes.length,0)===bytes.length)
     lock.hash=createHash('sha256').update(bytes).digest('hex')
     if(lock.write)lock.bytes=bytes
   }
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
   const result=fn(fields,rows)
   if(lock)lock.db=db
   return result
 }finally{if(!lock?.db)db.close()}
}
function inventory(root,lock){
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
   return {items,groups,members:links,links:links.length,orphans:links.filter(r=>!ids.has(r.a)||!gids.has(r.g)).length,
     legacy:options.length<2||!fields('collections')||!fields('membership'),
     sorted:items.filter(r=>Number.isSafeInteger(r.sortKey)).length,favorites:items.filter(r=>r.favorite===1).length}
 },lock)
 if(lock.groupsOnly)return {apps}
 const dir=path.join(root,'p2-shelf')
 const shelf=entry(dir,true)?read(path.join(dir,'shelf.db'),(fields,rows)=>({
   items:rows('items',['path','state']),pins:fields('pins')?rows('pins',['path']):[]
 })):null
 check(apps||shelf)
 return {apps,shelf}
}
function groupPlan(old,local){
 const names=new Set(local.groups.map(g=>g.name.trim().toLowerCase()))
 const unique=(rows,key)=>{
   const index=new Map()
   for(const row of rows){
     const k=key(row)
     index.set(k,index.has(k)?null:row.id)
   }
   return index
 }
 const source=r=>r.source.toLowerCase()
 const from=unique(old.items,source),to=unique(local.items,source)
 const groupIds=unique(old.groups,g=>g.name.trim().toLowerCase())
 const matched=new Map(old.items.map(r=>[r.id,from.get(source(r))===r.id?to.get(source(r)):null]))
 const members=new Map(old.groups.map(g=>[g.id,[]]))
 for(const {g,a} of old.members)members.get(g)?.push(matched.get(a))
 const add=[]
 let conflict=0,invalid=0,missing=0
 for(const group of old.groups){
   const name=group.name.trim(),key=name.toLowerCase()
   if(names.has(key)||groupIds.get(key)===null){conflict++;continue}
   if(!name||name.length>20||['全部','未分组','星标'].includes(name)||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name)){invalid++;continue}
   const ids=members.get(group.id)
   if(ids.some(id=>!Number.isSafeInteger(id)||id<=0)||new Set(ids).size!==ids.length){missing++;continue}
   add.push({name,ids})
 }
 return {add,summary:{names:add.map(g=>g.name),count:add.length,links:add.reduce((n,g)=>n+g.ids.length,0),conflict,invalid,missing}}
}
function commitGroups(current,target,add){
 const {db,bytes}=target
 check(add.length&&db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' LIMIT 1").get()===undefined)
 const backup='applications.before-groups-'+randomUUID()+'.db'
 const file=path.join(current,backup)
 fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600,flush:true})
 check(fs.readFileSync(file).equals(bytes))
 const insert=db.prepare('INSERT INTO collections(name) VALUES(?)')
 const link=db.prepare('INSERT INTO membership(g,a) VALUES(?,?)')
 for(const group of add){
   const result=insert.run(group.name)
   check(result.changes===1)
   for(const id of group.ids)check(link.run(result.lastInsertRowid,id).changes===1)
 }
 db.exec('COMMIT')
 return {added:add.length,backup}
}
function execute({source,current,revision}){
 const locks=[]
 try{return compare(source,current,revision,locks)}
 finally{
   // Closing SQLite rolls back an uncommitted target transaction. Keep the
   // raw descriptors open through COMMIT to preserve POSIX advisory locks.
   for(const item of locks.reverse()){
     try{item.db?.close()}finally{fs.closeSync(item.fd)}
   }
 }
}
function compare(source,current,revision,locks){
 for(const root of [source,current]){
   check(path.isAbsolute(root)&&!/^[/\\]{2}/.test(root)&&entry(root,true))
   check(path.relative(root,fs.realpathSync.native(root))==='')
 }
 check(path.relative(current,source)!=='')
 const groupsOnly=revision!==undefined
 const origin={locks,groupsOnly},target={locks,groupsOnly,write:groupsOnly}
 const old=inventory(source,origin),local=inventory(current,target)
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
 const plan=a&&local.apps?groupPlan(a,local.apps):null
 const fingerprint=origin.hash+':'+target.hash
 if(target.write){
   check(plan&&revision===fingerprint&&local.apps.groups.length+plan.add.length<=10000&&
     local.apps.links+plan.summary.links<=10000)
   return commitGroups(current,target,plan.add)
 }
 return {
   revision:fingerprint,plan:plan?.summary,
   apps:a&&{...conflicts(a.items,local.apps?.items||[],'source','name'),legacy:a.legacy,sorted:a.sorted,favorites:a.favorites},
   groups:a&&{...conflicts(a.groups,local.apps?.groups||[],'name'),links:a.links,orphans:a.orphans},
   shelf:s&&{...conflicts(s.items,local.shelf?.items||[],'path'),review:s.items.filter(r=>r.state!=='ready').length},
   pins:s&&conflicts(s.pins,local.shelf?.pins||[],'path')
 }
}
if(!isMainThread&&workerData?.paneUpgrade){
 try{parentPort.postMessage(execute(workerData))}
 catch{parentPort.postMessage(null)}
}
function dispatch(source,current,revision){
 return new Promise((resolve,reject)=>{
   const worker=new Worker(__filename,{workerData:{paneUpgrade:true,source,current,revision},resourceLimits:{maxOldGenerationSizeMb:96}})
   const timer=revision===undefined&&setTimeout(()=>worker.terminate(),8000)
   const fail=()=>reject(Error(revision!==undefined?'未导入分组。数据可能已变更、备份失败或数据库忙碌，请重新预览。':'无法检查。请选择其他版本的本地 PaneData，退出旧版后重试。数据库可能忙碌、损坏或格式不支持。'))
   let replied=false
   worker.once('message',value=>{replied=true;value?resolve(value):fail()})
   worker.once('error',fail)
   worker.once('exit',()=>{clearTimeout(timer);if(!replied)fail()})
 })
}

module.exports=(source,current)=>dispatch(source,current)
module.exports.importGroups=async(source,current,revision)=>{
 if(typeof revision!=='string'||!/^([0-9a-f]{64}):([0-9a-f]{64})$/.test(revision))throw Error('请重新预览旧版目录')
 return dispatch(source,current,revision)
}
