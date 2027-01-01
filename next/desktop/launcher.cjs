const fs=require('node:fs'),path=require('node:path'),{DatabaseSync}=require('node:sqlite')
function expand(s=''){return s.replace(/%([^%]+)%/g,(m,k)=>process.env[k]||m)}
function local(p){return /^[A-Za-z]:[\\/]/.test(p)&&!p.includes('"')}
function resolveLink(file,shell){
 if(/\.exe$/i.test(file)){
   if(!local(file)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile())throw Error('非本地程序或程序不存在')
   return {source:file,name:path.parse(file).name,exe:file,args:'',cwd:path.dirname(file)}
 }
 if(!/\.lnk$/i.test(file))throw Error('非快捷方式')
 const link=shell.readShortcutLink(file)
 const exe=expand(link.target)
 if(!local(exe)||!/.+\.exe$/i.test(exe))throw Error('非本地 EXE')
 if(!fs.existsSync(exe)||!fs.statSync(exe).isFile())throw Error('找不到程序')
 let cwd=expand(link.cwd)
 if(!local(cwd)||!fs.existsSync(cwd)||!fs.statSync(cwd).isDirectory())cwd=path.dirname(exe)
 return {source:file,name:path.parse(file).name,exe,args:link.args||'',cwd}
}
function launch(r,spawn=require('node:child_process').spawn){
 if(!local(r.exe)||!r.exe.toLowerCase().endsWith('.exe')||!fs.statSync(r.exe).isFile())throw Error('找不到程序，请重新导入')
 return new Promise((resolve,reject)=>{
  const p=spawn(r.exe,r.args?[r.args]:[],{argv0:'"'+r.exe+'"',windowsVerbatimArguments:true,cwd:r.cwd,detached:true,stdio:'ignore',shell:false})
  p.once('error',reject)
  p.once('spawn',()=>{p.unref();resolve()})
 })
}
// One ordering rule for the live library and older upgrade sources. A user's
// explicit drag order always takes precedence over an imported batch.
function appOrder(columns){
 const keys=[]
 if(columns.has('favorite'))keys.push('favorite DESC')
 if(columns.has('sortKey'))keys.push('sortKey IS NULL','sortKey')
 if(columns.has('importOrder'))keys.push(columns.has('sortKey')?'CASE WHEN sortKey IS NULL THEN importOrder END':'importOrder')
 return [...keys,'name COLLATE NOCASE','id'].join(',')
}
function library(home,shell){
 const guide=require('./guide.cjs')
 const isNew=guide.fresh(home)
 const db=new DatabaseSync(path.join(home,'applications.db'))
 db.exec('CREATE TABLE IF NOT EXISTS apps(id INTEGER PRIMARY KEY AUTOINCREMENT,source TEXT UNIQUE COLLATE NOCASE,name TEXT,exe TEXT,args TEXT,cwd TEXT)')
 if(!db.prepare('PRAGMA table_info(apps)').all().some(c=>c.name==='favorite'))db.exec('ALTER TABLE apps ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0')
 if(!db.prepare('PRAGMA table_info(apps)').all().some(c=>c.name==='customIcon'))db.exec('ALTER TABLE apps ADD COLUMN customIcon TEXT')
 if(!db.prepare('PRAGMA table_info(apps)').all().some(c=>c.name==='sortKey'))db.exec('ALTER TABLE apps ADD COLUMN sortKey INTEGER')
 const columns=new Set(db.prepare('PRAGMA table_info(apps)').all().map(c=>c.name))
 if(!columns.has('review')){
   db.exec('BEGIN IMMEDIATE')
   try{
     db.exec('ALTER TABLE apps ADD COLUMN review INTEGER NOT NULL DEFAULT 0')
     if(!columns.has('kind')){
       db.exec("ALTER TABLE apps ADD COLUMN kind TEXT NOT NULL DEFAULT 'lnk'; UPDATE apps SET kind='exe' WHERE lower(source) LIKE '%.exe'")
       // Legacy imports could save arguments without ever asking at import time.
       db.exec("UPDATE apps SET review=1 WHERE kind='lnk' AND length(args)>0")
     }
     db.exec('COMMIT')
   }catch(e){db.exec('ROLLBACK');throw e}
 }
 const list=()=>{
   // An upgrade worker may add importOrder while this connection is open.
   const fields=new Set(db.prepare('PRAGMA table_info(apps)').all().map(c=>c.name))
   return db.prepare("SELECT id,name,exe,source,favorite,kind,CASE WHEN review=0 AND kind IN ('exe','lnk') AND coalesce(args,'')='' THEN 1 ELSE 0 END AS sceneReady FROM apps ORDER BY "+appOrder(fields)).all()
 }
 function move(id,target,after){
   const rows=list(),source=rows.find(r=>r.id===id),dest=rows.find(r=>r.id===target)
   if(!source||!dest||id===target||source.favorite!==dest.favorite)throw Error('请在同一星标分组内排序')
   const others=rows.filter(r=>r.id!==id)
   others.splice(others.indexOf(dest)+(after?1:0),0,source)
   const update=db.prepare('UPDATE apps SET sortKey=? WHERE id=?')
   db.exec('BEGIN IMMEDIATE')
   try{others.forEach((r,i)=>update.run(i,r.id));db.exec('COMMIT')}
   catch(e){db.exec('ROLLBACK');throw e}
 }
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS collections(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE COLLATE NOCASE); CREATE TABLE IF NOT EXISTS membership(g INTEGER REFERENCES collections(id) ON DELETE CASCADE,a INTEGER REFERENCES apps(id) ON DELETE CASCADE,PRIMARY KEY(g,a))")
 function groups(){
   const all=db.prepare('SELECT id,name FROM collections ORDER BY id').all()
   const members=db.prepare('SELECT a FROM membership WHERE g=? ORDER BY a')
   return all.map(g=>({...g,ids:members.all(g.id).map(r=>r.a)}))
 }
 function saveGroup(id,name,ids){
   if(typeof name!=='string'||!name.trim()||name.trim().length>20||['全部','未分组','星标'].includes(name.trim()))throw Error('请填写 1 至 20 字的自定义组名')
   if(!Number.isSafeInteger(id)||!Array.isArray(ids)||!ids.every(Number.isSafeInteger))throw Error('分组数据无效')
   name=name.trim()
   if(db.prepare('SELECT id FROM collections WHERE name=? AND id<>?').get(name,id))throw Error('已存在同名分组')
   db.exec('BEGIN IMMEDIATE')
   try{
     if(!id)id=db.prepare('INSERT INTO collections(name) VALUES(?)').run(name).lastInsertRowid
     else if(!db.prepare('UPDATE collections SET name=? WHERE id=?').run(name,id).changes)throw Error('该组已不存在')
     db.prepare('DELETE FROM membership WHERE g=?').run(id)
     const insert=db.prepare('INSERT INTO membership(g,a) VALUES(?,?)')
     for(const appId of new Set(ids))insert.run(id,appId)
     db.exec('COMMIT')
     return id
   }catch(e){db.exec('ROLLBACK');throw e}
 }
 const put=db.prepare('INSERT INTO apps(source,name,exe,args,cwd,kind) VALUES(?,?,?,?,?,?) ON CONFLICT(source) DO UPDATE SET name=excluded.name,exe=excluded.exe,args=excluded.args,cwd=excluded.cwd,review=0')
 function applyRepair(old,next){
   const checked=resolveLink(old.source,shell)
   if(fs.statSync(old.exe,{throwIfNoEntry:false})?.isFile()||['exe','args','cwd'].some(k=>checked[k]!==next[k]))throw Error('程序或快捷方式已变化，请重新检查')
   const update=db.prepare('UPDATE apps SET exe=?,args=?,cwd=?,review=0 WHERE id=? AND source=? AND exe=? AND args=? AND cwd=?')
   if(!update.run(next.exe,next.args,next.cwd,old.id,old.source,old.exe,old.args,old.cwd).changes)throw Error('应用记录已变化，请重新检查')
 }
 const find=db.prepare('SELECT * FROM apps WHERE source=?')
 return {
 appearance(value){
   db.exec('CREATE TABLE IF NOT EXISTS pane_appearance(id INTEGER PRIMARY KEY CHECK(id=1),theme TEXT,alpha INTEGER,blur INTEGER)')
   if(value!==undefined){
     const percent=n=>Number.isInteger(n)&&n>=0&&n<=100
     if(!['system','light','dark'].includes(value?.theme)||
       !(value.alpha===null&&value.blur===null||percent(value.alpha)&&percent(value.blur)))throw Error('外观参数无效')
     db.prepare('INSERT OR REPLACE INTO pane_appearance VALUES(1,?,?,?)').run(value.theme,value.alpha,value.blur)
   }
   return db.prepare('SELECT theme,alpha,blur FROM pane_appearance WHERE id=1').get()||{theme:'light',alpha:null,blur:null}
 },
 list,move,groups,saveGroup,web:require('./bookmarks.cjs').library(db),guide:guide.create(db,isNew),sidebar:require('./sidebar.cjs').storage(db),hotkey:require('./hotkey.cjs').storage(db),
 approveLaunch(row){
   const update=db.prepare('UPDATE apps SET review=0 WHERE id=? AND review=1 AND source=? AND exe=? AND args=? AND cwd IS ?')
   if(!update.run(row.id,row.source,row.exe,row.args,row.cwd).changes)throw Error('应用记录已变化，请重新检查')
 },
 async audit(){
   const rows=[]
   for(const old of db.prepare("SELECT * FROM apps WHERE kind IN ('exe','lnk') ORDER BY name COLLATE NOCASE,id").all()){
     await new Promise(done=>setImmediate(done))
     try{if((await fs.promises.stat(old.exe)).isFile())continue}
     catch(e){
       if(!['ENOENT','ENOTDIR'].includes(e.code)){
         rows.push({old,error:'无法检查程序位置，请检查权限或磁盘连接'})
         continue
       }
     }
     try{rows.push({old,next:resolveLink(old.source,shell)})}
     catch{rows.push({old,error:'原快捷方式无法解析，请检查安装位置后重新导入'})}
   }
   return rows
 },
 repairBatch(rows,indices){
   if(!Array.isArray(indices)||!indices.length)throw Error('请选择要修复的应用')
   const chosen=new Set(indices)
   db.exec('BEGIN IMMEDIATE')
   try{
     for(const i of chosen){
       if(!Number.isSafeInteger(i)||!rows[i]?.next)throw Error('请选择可修复的应用')
       applyRepair(rows[i].old,rows[i].next)
     }
     db.exec('COMMIT')
     return {notice:'已修复 '+chosen.size+' 项，未启动程序'}
   }catch(e){db.exec('ROLLBACK');throw e}
 },
 async repair(id,confirm){
   const old=this.get(id)
   if(!old)throw Error('应用已移除')
   if(!old.exe)throw Error('该入口不需要修复程序路径')
   const usable=()=>fs.statSync(old.exe,{throwIfNoEntry:false})?.isFile()
   if(usable())return false
   let next
   try{next=resolveLink(old.source,shell)}
   catch{throw Error('原程序和快捷方式均不可用，请检查安装位置并重新导入快捷方式。')}
   if(!await confirm(old,next))return false
   applyRepair(old,next)
   return true
 },
 async catalog(kind){
   return (await require('./windows.cjs').catalog(kind)).map(r=>({...r,status:find.get(r.source)?'已有':'新增'}))
 },
 rename(id,title){
   if(typeof title!=='string'||!title.trim()||title.trim().length>60)throw Error('请输入 1 至 60 字的名称')
   if(!db.prepare("UPDATE apps SET name=? WHERE id=? AND kind IN ('shell','store')").run(title.trim(),id).changes)throw Error('入口不存在')
 },
 async inspect(files){
   const rows=[]
   for(const source of new Set(files)){
     try{
       const r=resolveLink(source,shell),old=find.get(source)
       const status=!old?'新增':['name','exe','args','cwd'].every(k=>old[k]===r[k])?'已有':'更新'
       rows.push({...r,status})
     }catch(e){rows.push({source,name:path.parse(source).name,error:e.message,status:'跳过'})}
     await new Promise(done=>setImmediate(done))
   }
   return rows
 },
 commit(rows,indices,group){
   if(!Array.isArray(indices)||!indices.length||!Number.isSafeInteger(group)||group<0)throw Error('选择无效')
   const join=db.prepare('INSERT OR IGNORE INTO membership(g,a) VALUES(?,?)')
   let changed=0,joined=0
   db.exec('BEGIN IMMEDIATE')
   try{
     if(group&&!db.prepare('SELECT id FROM collections WHERE id=?').get(group))throw Error('目标分组已不存在，请重新导入')
     for(const i of new Set(indices)){
       const r=rows[i]
       if(!Number.isSafeInteger(i)||!r||r.error)throw Error('请重新选择有效项')
       if(r.kind){
         if(!require('./windows.cjs').valid(r.kind,r.source))throw Error('无效入口')
         changed+=db.prepare('INSERT INTO apps(source,name,kind) VALUES(?,?,?) ON CONFLICT(source) DO NOTHING').run(r.source,r.name,r.kind).changes
       }else{
         const now=resolveLink(r.source,shell)
         if(['exe','args','cwd'].some(k=>now[k]!==r[k]))throw Error(r.name+' 已变化，请重新扫描')
         if(r.status!=='已有'){put.run(r.source,r.name,r.exe,r.args,r.cwd,/\.exe$/i.test(r.source)?'exe':'lnk');changed++}
       }
       const id=find.get(r.source)?.id
       if(!id)throw Error('应用列表已变化，请重新扫描')
       if(group)joined+=join.run(group,id).changes
     }
     db.exec('COMMIT')
     return {group,notice:'新增或更新 '+changed+' 项'+(group?' · 新加入分组 '+joined+' 项':'')}
   }catch(e){db.exec('ROLLBACK');throw e}
 },
 dropGroup:id=>db.prepare('DELETE FROM collections WHERE id=?').run(id),
 get:id=>db.prepare('SELECT * FROM apps WHERE id=?').get(id),
 setIcon:(id,src)=>db.prepare('UPDATE apps SET customIcon=? WHERE id=?').run(src,id),
 toggle:id=>db.prepare('UPDATE apps SET favorite=1-favorite WHERE id=?').run(id),
 remove:id=>db.prepare('DELETE FROM apps WHERE id=?').run(id),
 close:()=>db.close(),
 async add(files){
  let added=0,updated=0,same=0
  const skipped=[]
  for(const file of new Set(files)){
   try{
    if(!/\.lnk$/i.test(file))throw Error('非快捷方式')
    const r=resolveLink(file,shell),old=find.get(file)
    if(old&&['name','exe','args','cwd'].every(k=>old[k]===r[k]))same++
    else{put.run(file,r.name,r.exe,r.args,r.cwd,'lnk');old?updated++:added++}
   }catch(e){skipped.push(path.basename(file)+' · '+e.message)}
   await new Promise(done=>setImmediate(done))
  }
  return {notice:'新增 '+added+' · 更新 '+updated+' · 已有 '+same+' · 跳过 '+skipped.length,skipped}
 }
 }
}
async function scan(roots,deep){
 const files=[],errors=[]
 async function walk(dir){
  let entries
  try{entries=await fs.promises.readdir(dir,{withFileTypes:true})}catch(e){errors.push(dir+' · '+e.code);return}
  for(const e of entries){
   const f=path.join(dir,e.name)
   if(e.isFile()&&/\.lnk$/i.test(e.name))files.push(f)
   else if(deep&&e.isDirectory()&&!e.isSymbolicLink())await walk(f)
  }
 }
 for(const root of new Set(roots))await walk(root)
 return {files,errors}
}
module.exports={activate:require('./focus.cjs').activate,library,scan,launch,resolveLink,appOrder}
