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
     const order=name==='apps'?' ORDER BY '+require('./launcher.cjs').appOrder(cols):''
     for(const row of db.prepare('SELECT '+columns.join(',')+' FROM main.'+name+' NOT INDEXED'+order+' LIMIT 10001').iterate()){
       for(const value of Object.values(row)){
         check(value===null||typeof value==='string'||Number.isSafeInteger(value))
         if(typeof value==='string')chars+=value.length
       }
       check(result.length<10000&&chars<=4000000)
       result.push(row)
     }
     return result
   }
   const count=name=>{
     check(['apps','collections','items','pins','bookmarks'].includes(name))
     return fields(name)?db.prepare('SELECT count(*) AS n FROM main.'+name+' NOT INDEXED').get().n:0
   }
   const preference=(table,key,id=1)=>{
     try{
       check((table==='prefs'&&key==='body')||(table==='sidebar'&&key==='settings'))
       const cols=fields(table)
       if(!cols?.has('id')||!cols.has(key))return
       const values=db.prepare('SELECT '+key+' AS raw FROM main.'+table+' NOT INDEXED WHERE id=? AND length(CAST('+key+' AS blob))<=4096 LIMIT 2').all(id)
       if(values.length===1&&typeof values[0].raw==='string')return JSON.parse(values[0].raw)
     }catch{}
   }
   const result=fn(fields,rows,count,preference)
   if(lock)lock.db=db
   return result
 }finally{if(!lock?.db)db.close()}
}
function inventory(root,lock){
 const apps=read(path.join(root,'applications.db'),(fields,rows,count,preference)=>{
   const cols=fields('apps')
   const options=['favorite','sortKey','importOrder','kind','exe','args','cwd'].filter(k=>cols?.has(k))
   const items=rows('apps',['id','name','source',...options])
   const groups=fields('collections')?rows('collections',['id','name']):[]
   const links=fields('membership')?rows('membership',['g','a']):[]
   check(items.every(r=>Number.isSafeInteger(r.id)&&[undefined,0,1].includes(r.favorite)&&
     (r.sortKey==null||Number.isSafeInteger(r.sortKey))&&(r.importOrder==null||Number.isSafeInteger(r.importOrder))))
   check(groups.every(r=>Number.isSafeInteger(r.id)))
   check(links.every(r=>Number.isSafeInteger(r.g)&&Number.isSafeInteger(r.a)))
   const ids=new Set(items.map(r=>r.id)),gids=new Set(groups.map(r=>r.id))
   check(ids.size===items.length&&gids.size===groups.length)
   const config=preference('sidebar','settings')
   const edge=[32,40,48].includes(config?.size)&&typeof config.snap==='boolean'&&typeof config.auto==='boolean'?
     {size:config.size,snap:config.snap,auto:config.auto}:null
   const bookmarks=fields('bookmarks')?rows('bookmarks',['id','title','url']):[]
   return {bookmarks,edge,items,groups,members:links,links:links.length,orphans:links.filter(r=>!ids.has(r.a)||!gids.has(r.g)).length,
     legacy:!cols.has('favorite')||!cols.has('sortKey')||!fields('collections')||!fields('membership'),
     sorted:items.filter(r=>Number.isSafeInteger(r.sortKey)).length,favorites:items.filter(r=>r.favorite===1).length}
 },lock)
 if(lock.groupsOnly)return {apps}
 lock.shelf={locks:lock.locks}
 const shelf=shelfInventory(root,lock.shelf)
 check(apps||shelf)
 return {apps,shelf}
}
let validateDock
function dockSnapshot(preference){
 const raw=preference('prefs','body',3)
 if(raw?.type==='dock'&&raw.schemaVersion===1&&validateDock){
   try{return validateDock(raw.dock)}catch{}
 }
}
function shelfInventory(root,lock){
 const dir=path.join(root,'p2-shelf')
 if(!entry(dir,true))return null
 return read(path.join(dir,'shelf.db'),(fields,rows,count,preference)=>{
   const items=fields('items'),pins=fields('pins')
   const config=preference('prefs','body')
   return {
     dock:dockSnapshot(preference),
     delay:config?.schemaVersion===1&&[160,320,500].includes(config.delay)?config.delay:null,
     items:rows('items',['path','state',...['stamp','bytes'].filter(k=>items?.has(k))]),
     pins:pins?rows('pins',pins.has('token')?['path','token']:['path']):[]
   }
 },lock)
}
function localReference(file,roots){
 if(typeof file!=='string'||!path.isAbsolute(file)||file.length>2048||unsafe.test(file)||
   file!==path.normalize(file)||file.trim()!==file||/^[/\\]{2}/.test(file))return false
 if(process.platform==='win32'&&(!/^[a-z]:\\/i.test(file)||file.slice(3).split('\\').some(
   p=>/[<>:"|?*]|[. ]$/.test(p)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])([ .]|$)/i.test(p))))return false
 return roots.every(root=>{
   const relative=path.relative(root,file)
   return path.isAbsolute(relative)||relative==='..'||relative.startsWith('..'+path.sep)
 })
}
function shelfPlan(old,local,roots){
 const key=r=>path.normalize(r.path).toLowerCase()
 const counts=new Map()
 for(const r of [...old.items,...old.pins,...local.items,...local.pins])counts.set(key(r),(counts.get(key(r))||0)+1)
 const entries=[]
 let conflict=0,invalid=0
 for(const pin of [false,true]){
   for(const r of pin?old.pins:old.items){
     if(counts.get(key(r))!==1){conflict++;continue}
     const eligible=pin?typeof r.token==='string'&&!!r.token:
       r.state==='ready'&&typeof r.stamp==='string'&&!!r.stamp&&Number.isSafeInteger(r.bytes)&&r.bytes>=0
     if(!eligible||!localReference(r.path,roots)){invalid++;continue}
     entries.push({...r,id:entries.length+1,pin})
   }
 }
 return {entries,conflict,invalid}
}
function verifyReference(r,helpers){
 const file=r.path
 // Reject symlink and junction ancestors before accessing the selected leaf.
 let part=path.parse(file).root
 for(const name of file.slice(part.length).split(path.sep)){
   part=path.join(part,name)
   if(fs.lstatSync(part).isSymbolicLink())throw Error('链接路径')
 }
 const stat=fs.lstatSync(file)
 if(path.relative(file,fs.realpathSync.native(file))!=='')throw Error('路径已变化')
 if(r.pin){
   if(!stat.isDirectory()||helpers.identity(file)!==r.token)throw Error('目录已变化')
   fs.accessSync(file,fs.constants.R_OK|fs.constants.W_OK)
 }else{
   if(!stat.isFile()||stat.nlink!==1)throw Error('文件类型不支持')
   fs.accessSync(file,fs.constants.R_OK)
   const now=helpers.inspect(file)
   if(now.stamp!==r.stamp||now.bytes!==r.bytes)throw Error('文件已变化')
 }
}
function commitShelf(source,current,revision,locks,ids,helpers){
 const origin={locks},target={locks,write:true}
 const old=shelfInventory(source,origin),local=shelfInventory(current,target)
 check(old&&local&&revision===origin.hash+':'+target.hash)
 const wanted=new Set(ids)
 const rows=shelfPlan(old,local,[source,current]).entries.filter(r=>wanted.has(r.id))
 check(rows.length&&ids.length===rows.length)
 const good=[],skipped=[]
 for(const r of rows){
   try{verifyReference(r,helpers);good.push(r)}
   catch(e){skipped.push(r.path+' · '+(e.code?'缺失或不可访问':e.message))}
 }
 const pins=good.filter(r=>r.pin).length,files=good.length-pins
 if(!good.length)return {files,pins,skipped}
 check(local.items.length+files<=10000&&local.pins.length+pins<=10000)
 const backup=backupLibrary(current,target,'shelf')
 const add=target.db.prepare("INSERT INTO items(path,stamp,bytes,state) VALUES(?,?,?,'ready')")
 const pin=target.db.prepare('INSERT INTO pins(path,token) VALUES(?,?)')
 for(const r of good){
   verifyReference(r,helpers)
   check((r.pin?pin.run(r.path,r.token):add.run(r.path,r.stamp,r.bytes)).changes===1)
 }
 target.db.exec('COMMIT')
 return {files,pins,skipped,backup}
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
const unsafe=/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/
function canonical(file,ext){
 if(typeof file!=='string'||file.length>259||unsafe.test(file)||!/^[a-z]:\\/i.test(file)||
   !file.toLowerCase().endsWith('.'+ext)||path.win32.normalize(file)!==file)return false
 return file.slice(3).split('\\').every(p=>p&&!/[<>:"|?*%]|[. ]$/.test(p)&&
   !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])([ .]|$)/i.test(p))
}
function validEntry(r){
 const {id,name,kind,source}=r
 if(id<=0||typeof name!=='string'||typeof source!=='string'||!name.trim()||name!==name.trim()||
   name.length>60||unsafe.test(name)||unsafe.test(source)||(r.args!=null&&r.args!==''))return false
 if(require('./windows.cjs').valid(kind,source))return (r.exe==null||r.exe==='')&&(r.cwd==null||r.cwd==='')
 return ['exe','lnk'].includes(kind)&&canonical(source,kind)&&canonical(r.exe,'exe')&&
   (kind!=='exe'||source===r.exe)&&(r.cwd==null||r.cwd===''||r.cwd===path.win32.dirname(r.exe))
}
function favoritePlan(old,local){
 const key=r=>r.source.trim().replaceAll('/','\\').toLowerCase()
 function unique(rows){
   const map=new Map()
   for(const r of rows)map.set(key(r),map.has(key(r))?null:r)
   return map
 }
 const from=unique(old.items),to=unique(local.items)
 const entries=[]
 let existing=0,unmatched=0
 for(const r of old.items){
   if(r.favorite!==1)continue
   const target=to.get(key(r))
   const incomplete=['exe','lnk'].includes(r.kind)&&[r,target].some(row=>row?.args===undefined||row?.cwd===undefined)
   if(incomplete||!from.get(key(r))||!target||target.id<=0||target.kind!==r.kind||
      !validEntry(r)||!validEntry(target)||target.source.toLowerCase()!==r.source.toLowerCase()||
      (r.exe||'').toLowerCase()!==(target.exe||'').toLowerCase()){
     unmatched++
     continue
   }
   if(target.favorite===1){existing++;continue}
   if(target.favorite!==0){unmatched++;continue}
   entries.push({id:target.id,name:target.name,kind:target.kind,source:target.source,exe:target.exe||null})
 }
 return {entries,existing,unmatched}
}
function commitFavorites(current,target,plan,ids){
 const eligible=new Set(plan.entries.map(r=>r.id))
 check(Array.isArray(ids)&&ids.length&&new Set(ids).size===ids.length&&ids.every(id=>eligible.has(id)))
 const backup=backupLibrary(current,target,'favorites')
 const update=target.db.prepare('UPDATE apps SET favorite=1 WHERE id=? AND favorite=0')
 for(const id of ids)check(update.run(id).changes===1)
 target.db.exec('COMMIT')
 return {added:ids.length,backup}
}
function candidates(old,local){
 const index=(rows,field)=>{
   const seen=new Map()
   for(const r of rows){
     const key=r[field].trim().toLowerCase().replaceAll('/','\\')
     seen.set(key,(seen.get(key)||0)+1)
   }
   return r=>seen.get(r[field].trim().toLowerCase().replaceAll('/','\\'))===1
 }
 const all=old.items.concat(local.items)
 const uniqueName=index(all,'name'),uniqueSource=index(all,'source')
 const targetKey=r=>typeof r.exe==='string'&&r.exe.trim().toLowerCase().replaceAll('/','\\')
 const existingTargets=new Set(local.items.map(targetKey).filter(Boolean))
 const entries=[]
 let conflict=0,invalid=0
 for(const r of old.items){
   const {id,name,source,kind}=r
   if(!uniqueName(r)||!uniqueSource(r)||existingTargets.has(targetKey(r))){conflict++;continue}
   if(!validEntry(r)){invalid++;continue}
   entries.push({id,name,source,kind,exe:r.exe||null})
 }
 const uniqueExe=index(entries.filter(r=>r.exe),'exe')
 const safe=entries.filter(r=>!r.exe||uniqueExe(r))
 return {entries:safe,conflict:conflict+entries.length-safe.length,invalid}
}
// The main process checks only confirmed paths. Never use launch arguments,
// working directories or custom icons supplied by the old database.
function available(r,shell){
 if(!r.exe)return require('./windows.cjs').valid(r.kind,r.source)
 try{
   for(const file of new Set([r.source,r.exe]))if(!fs.lstatSync(file).isFile())return false
   const resolved=require('./launcher.cjs').resolveLink(r.source,{readShortcutLink:file=>{
     const link=shell.readShortcutLink(file)
     check(link.target===r.exe&&!link.args&&(!link.cwd||link.cwd===path.win32.dirname(r.exe)))
     return {target:r.exe}
   }})
   return resolved.exe===r.exe&&!resolved.args
 }catch{return false}
}
function commitApps(current,target,plan,selected){
 const wanted=new Map(selected.map(r=>[r.id,r]))
 const rows=plan.entries.filter(r=>wanted.has(r.id))
 check(rows.length>0&&rows.length===selected.length)
 for(const r of rows)check(['name','source','kind','exe'].every(k=>r[k]===wanted.get(r.id)[k]))
 const backup=backupLibrary(current,target,'apps')
 const db=target.db
 // Only the new records receive an append position. Adding the nullable
 // column in this transaction keeps the previous schema on rollback.
 if(!db.prepare('PRAGMA table_info(apps)').all().some(c=>c.name==='importOrder'))
   db.exec('ALTER TABLE apps ADD COLUMN importOrder INTEGER')
 let position=db.prepare('SELECT coalesce(max(importOrder),0) AS last FROM apps').get().last
 check(Number.isSafeInteger(position+rows.length))
 const insert=db.prepare('INSERT INTO apps(name,source,kind,exe,args,cwd,review,customIcon,importOrder) VALUES(?,?,?,?,?,?,?,?,?)')
 for(const r of rows){
   const result=insert.run(r.name,r.source,r.kind,r.exe,r.exe?'':null,r.exe?path.win32.dirname(r.exe):null,
     r.exe?1:0,r.kind==='lnk'?require('./icons.cjs').EXE_ICON:null,++position)
   check(result.changes===1)
 }
 target.db.exec('COMMIT')
 return {added:rows.length,backup}
}
function backupLibrary(current,target,scope){
 const {db,bytes}=target
 check(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' LIMIT 1").get()===undefined)
 const backup=(scope==='shelf'?'shelf.before-import':'applications.before-'+scope)+'-'+randomUUID()+'.db'
 const file=path.join(current,backup)
 fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600,flush:true})
 check(fs.readFileSync(file).equals(bytes))
 return backup
}
function webPlan(old,current){
 const {webAddress}=require('./bookmarks.cjs')
 const known=new Set(current.map(row=>row.url)),ids=new Set(),entries=[]
 let invalid=0,duplicate=0
 for(const row of old){
   try{
     check(Number.isSafeInteger(row.id)&&row.id>0&&!ids.has(row.id))
     ids.add(row.id)
     const url=webAddress(row.url)
     check(typeof row.title==='string'&&row.title.trim()&&row.title.length<=100&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(row.title))
     if(known.has(url)){duplicate++;continue}
     known.add(url)
     entries.push({id:row.id,title:row.title,url})
   }catch{invalid++}
 }
 return {entries,duplicate,invalid,total:old.length}
}
function commitWeb(current,target,plan,selection){
 const wanted=new Set(selection)
 const chosen=plan.entries.filter(r=>wanted.has(r.id)).sort((a,b)=>a.id-b.id)
 check(chosen.length&&chosen.length===selection.length)
 const backup=backupLibrary(current,target,'bookmarks')
 const web=require('./bookmarks.cjs').library(target.db)
 check(web.list().length+chosen.length<=500)
 for(const row of chosen)web.add(row)
 target.db.exec('COMMIT')
 return {added:chosen.length,backup}
}
function commitGroups(current,target,add){
 check(add.length)
 const {db}=target,backup=backupLibrary(current,target,'groups')
 const inserted=[],version=()=>db.prepare('PRAGMA data_version').get().data_version
 const initial=version()
 const insert=db.prepare('INSERT INTO collections(name) VALUES(?)')
 const link=db.prepare('INSERT INTO membership(g,a) VALUES(?,?)')
 for(const group of add){
   const result=insert.run(group.name)
   check(result.changes===1)
   inserted.push({id:result.lastInsertRowid,name:group.name,links:group.ids.length})
   for(const id of group.ids)check(link.run(result.lastInsertRowid,id).changes===1)
 }
 db.exec('COMMIT')
 // Undo is optional. A post-commit read failure must never report a failed import.
 let undo
 try{
   db.exec('BEGIN IMMEDIATE')
   const bytes=fs.fstatSync(target.fd).size
   check(bytes<=64*1024*1024&&initial===version())
   const buffer=Buffer.alloc(bytes)
   check(fs.readSync(target.fd,buffer,0,bytes,0)===bytes)
   undo={hash:createHash('sha256').update(buffer).digest('hex'),inserted}
 }catch{}
 return {added:add.length,backup,undo}
}
function undoGroups(current,receipt,locks){
 check(path.isAbsolute(current)&&entry(current,true)&&path.relative(current,fs.realpathSync.native(current))==='')
 const target={locks,write:true,groupsOnly:true}
 inventory(current,target)
 check(target.hash===receipt.hash&&receipt.inserted.length)
 const {db}=target
 // Decline unexpected cascades into tables outside the two being reverted.
 check(!db.prepare("SELECT 1 FROM sqlite_schema s, pragma_foreign_key_list(s.name) f WHERE s.type='table' AND lower(f.[table]) IN ('collections','membership') AND NOT (s.name='membership' AND f.[from]='g' AND f.[table]='collections') LIMIT 1").get())
 const backup=backupLibrary(current,target,'undo-groups')
 const unlink=db.prepare('DELETE FROM membership WHERE g=?')
 const drop=db.prepare('DELETE FROM collections WHERE id=? AND name=?')
 for(const group of receipt.inserted){
   check(unlink.run(group.id).changes===group.links)
   check(drop.run(group.id,group.name).changes===1)
 }
 db.exec('COMMIT')
 return {removed:receipt.inserted.length,backup}
}
function execute({source,current,revision,selected},helpers){
 const locks=[]
 try{return selected?.undo?undoGroups(current,selected.undo,locks):compare(source,current,revision,locks,selected,helpers)}
 finally{
   // Closing SQLite rolls back an uncommitted target transaction. Keep the
   // raw descriptors open through COMMIT to preserve POSIX advisory locks.
   for(const item of locks.reverse()){
     try{item.db?.close()}finally{fs.closeSync(item.fd)}
   }
 }
}
function compare(source,current,revision,locks,selected,helpers){
 for(const root of [source,current]){
   check(path.isAbsolute(root)&&!/^[/\\]{2}/.test(root)&&entry(root,true))
   check(path.relative(root,fs.realpathSync.native(root))==='')
 }
 check(path.relative(current,source)!=='')
 if(selected?.shelf)return commitShelf(source,current,revision,locks,selected.shelf,helpers)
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
 const appPlan=plan?candidates(a,local.apps):null
 const favorites=plan?favoritePlan(a,local.apps):null
 const web=a&&local.apps?webPlan(a.bookmarks,local.apps.bookmarks):null
 const fingerprint=origin.hash+':'+target.hash
 if(target.write){
   check(plan&&revision===fingerprint)
   if(selected?.bookmarks)return commitWeb(current,target,web,selected.bookmarks)
   if(selected?.favorites)return commitFavorites(current,target,favorites,selected.favorites)
   if(selected&&!selected.groups){
     check(local.apps.items.length+selected.length<=10000)
     return commitApps(current,target,appPlan,selected)
   }
   const names=selected?.groups
   const wanted=names&&new Set(names)
   const add=wanted?plan.add.filter(g=>wanted.has(g.name)):plan.add
   check(!wanted||add.length===names.length)
   check(local.apps.groups.length+add.length<=10000&&
     local.apps.links+add.reduce((sum,g)=>sum+g.ids.length,0)<=10000)
   return commitGroups(current,target,add)
 }
 const refs=s&&local.shelf?shelfPlan(s,local.shelf,[source,current]):null
 if(refs){
   refs.revision=origin.shelf.hash+':'+target.shelf.hash
   refs.entries=refs.entries.map(({id,pin,path})=>({id,pin,path}))
 }
 return {
   web,paneOptions:{...(s?.dock?{dock:s.dock}:{}),edge:a?.edge||null,delay:s?.delay||null},
   refs,groupSizes:plan?.add.map(g=>g.ids.length),revision:fingerprint,appPlan,favorites,plan:plan?.summary,
   apps:a&&{...conflicts(a.items,local.apps?.items||[],'source','name'),legacy:a.legacy,sorted:a.sorted,favorites:a.favorites},
   groups:a&&{...conflicts(a.groups,local.apps?.groups||[],'name'),links:a.links,orphans:a.orphans},
   shelf:s&&{...conflicts(s.items,local.shelf?.items||[],'path'),review:s.items.filter(r=>r.state!=='ready').length},
   pins:s&&conflicts(s.pins,local.shelf?.pins||[],'path')
 }
}
function summarize({name,source}){
 try{
   check(entry(path.dirname(source),true)&&entry(source,true))
   check(fs.realpathSync.native(source).toLowerCase()===source.toLowerCase())
   const apps=read(path.join(source,'applications.db'),(fields,rows,count)=>{
     check(fields('apps')?.has('id'))
     return {apps:count('apps'),groups:count('collections'),bookmarks:count('bookmarks')}
   })
   const dir=path.join(source,'p2-shelf')
   const shelf=entry(dir,true)&&read(path.join(dir,'shelf.db'),(fields,rows,count,preference)=>{
     check(fields('items')?.has('path'))
     return {items:count('items'),pins:count('pins'),...(dockSnapshot(preference)?{dock:true}:{})}
   })
   check(apps||shelf)
   return {name,apps:0,groups:0,bookmarks:0,items:0,pins:0,...apps,...shelf}
 }catch{return {name,unavailable:true}}
}
if(!isMainThread&&workerData?.paneSummary){
 import('./config.mjs').then(api=>{validateDock=api.dockStyle;parentPort.postMessage(workerData.paneSummary.map(summarize))})
}
if(!isMainThread&&workerData?.paneUpgrade){
 const helpers=workerData.selected?.shelf?import('../shelf.mjs'):import('./config.mjs').then(api=>{validateDock=api.dockStyle})
 helpers.then(api=>parentPort.postMessage(execute(workerData,api))).catch(()=>parentPort.postMessage(null))
}
function dispatch(source,current,revision,selected){
 return new Promise((resolve,reject)=>{
   const worker=new Worker(__filename,{workerData:{paneUpgrade:true,source,current,revision,selected},resourceLimits:{maxOldGenerationSizeMb:96}})
   const timer=revision===undefined&&setTimeout(()=>worker.terminate(),8000)
   const fail=()=>reject(Error(selected?.undo?'无法撤销。应用库可能已变化、正在使用或无法备份，未移除分组。':selected?.shelf?'未导入引用。请检查暂存库、路径与备份权限后重新预览。':selected?.favorites?'未补齐收藏。数据可能已变更或备份失败，请重新预览。':selected&&!selected.groups?'未导入应用。请检查两边的应用库和备份目录后重新预览。':revision!==undefined?'未导入分组。数据可能已变更、备份失败或数据库忙碌，请重新预览。':'无法检查。请选择其他版本的本地 PaneData，退出旧版后重试。数据库可能忙碌、损坏或格式不支持。'))
   let replied=false
   worker.once('message',value=>{replied=true;value?resolve(value):fail()})
   worker.once('error',fail)
   worker.once('exit',()=>{clearTimeout(timer);if(!replied)fail()})
 })
}

module.exports=(source,current)=>dispatch(source,current)
module.exports.summaries=versions=>new Promise(resolve=>{
 if(!versions.length)return resolve([])
 const worker=new Worker(__filename,{workerData:{paneSummary:versions},resourceLimits:{maxOldGenerationSizeMb:64}})
 const timer=setTimeout(()=>worker.terminate(),5000)
 const fallback=()=>resolve(versions.map(({name})=>({name,unavailable:true})))
 worker.once('message',resolve)
 worker.once('error',fallback)
 worker.once('exit',()=>{clearTimeout(timer);fallback()})
})
module.exports.undoGroups=(current,undo)=>dispatch(null,current,'undo',{undo})
module.exports.importGroups=async(source,current,revision,names)=>{
 if(typeof revision!=='string'||!/^([0-9a-f]{64}):([0-9a-f]{64})$/.test(revision))throw Error('请重新预览旧版目录')
 if(names!==undefined){
   if(!Array.isArray(names)||!names.length||names.length>10000)throw Error('请重新预览并选择分组')
   return dispatch(source,current,revision,{groups:names})
 }
 return dispatch(source,current,revision)
}

module.exports.importApps=async(source,current,revision,chosen,shell)=>{
 if(typeof revision!=='string'||!chosen.length)throw Error('请重新预览并选择应用')
 const selected=[],skipped=[]
 for(const r of chosen){
   if(available(r,shell))selected.push(r)
   else skipped.push(r.name)
 }
 if(!selected.length)throw Error('未导入。所选路径失效、目标已变更或无法检查，请重新添加。')
 const result=await dispatch(source,current,revision,selected)
 return {...result,skipped}
}

module.exports.importFavorites=async(source,current,revision,ids)=>{
 if(typeof revision!=='string'||!Array.isArray(ids)||!ids.length)throw Error('请重新预览并选择收藏')
 return dispatch(source,current,revision,{favorites:ids})
}

module.exports.importWeb=async(source,current,revision,ids)=>{
 if(typeof revision!=='string'||!Array.isArray(ids)||!ids.length||ids.length>500)throw Error('请重新预览并选择网页')
 return dispatch(source,current,revision,{bookmarks:ids})
}
module.exports.importShelf=async(source,current,revision,ids)=>{
 if(typeof revision!=='string'||!Array.isArray(ids)||!ids.length)throw Error('请重新预览并选择引用')
 return dispatch(source,current,revision,{shelf:ids})
}
