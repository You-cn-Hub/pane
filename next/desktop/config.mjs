import {isAbsolute,normalize} from 'node:path'
import {statSync} from 'node:fs'
const max=65536
export function dockStyle(d){
 const skins=['onyx','jade','violet','crystal','smoke']
 const range=(v,min,max,step)=>Number.isInteger(v)&&v>=min&&v<=max&&(v-min)%step===0
 if(!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).length!==(Object.hasOwn(d,'blur')?9:8)||
    (Object.hasOwn(d,'blur')&&!range(d.blur,0,100,1))||
    ![...skins,'pearl'].includes(d.skin)||!skins.includes(d.dark)||
    !range(d.size,32,60,2)||!range(d.alpha,['smoke','crystal'].includes(d.skin)?0:25,100,1)||
    !range(d.speed,50,200,10)||!range(d.inertia,0,100,5)||
    typeof d.auto!=='boolean'||typeof d.snap!=='boolean')throw Error('Dock 配置无效')
 return {skin:d.skin,dark:d.skin==='pearl'?d.dark:d.skin,size:d.size,alpha:d.alpha,
   speed:d.speed,inertia:d.inertia,auto:d.auto,snap:d.snap,...(d.blur===undefined?{}:{blur:d.blur})}
}
export function parseConfig(raw){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>max)throw Error('配置超过 64 KB')
 const o=JSON.parse(raw)
 if(o?.schemaVersion!==1)throw Error('不支持此配置版本')
 if(Object.keys(o).some(k=>!['schemaVersion','mode','delay','pins','dock'].includes(k))||
   !['classic','glass'].includes(o.mode)||![160,320,500].includes(o.delay))throw Error('配置字段无效')
 if(o.dock!==undefined)o.dock=dockStyle(o.dock)
 if(o.pins!==undefined){
   if(!Array.isArray(o.pins)||o.pins.length>100)throw Error('目录数量无效')
   for(const p of o.pins){
     if(typeof p!=='string'||!isAbsolute(p)||p.length>2048||/[\x00-\x1f]/.test(p)||
       /^[\\/]{2}/.test(p)||normalize(p)!==p||
       (process.platform==='win32'&&!/^[a-z]:\\/i.test(p)))throw Error('仅允许规范的本地绝对路径')
   }
   o.pins=[...new Set(o.pins)]
 }
 return o
}
export function preview(shelf,raw){
 const cfg=parseConfig(raw),known=new Set(shelf.pins().map(p=>p.path))
 const paths=(cfg.pins||[]).map(path=>{
   let status='新增'
   if(known.has(path))status='保留本机'
   else try{if(!statSync(path).isDirectory())status='不可用'}catch{status='不可用'}
   return {path,status}
 })
 return {cfg,paths}
}
export function settings(shelf){
 const db=shelf.db
 db.exec('CREATE TABLE IF NOT EXISTS prefs (id INTEGER PRIMARY KEY, body TEXT NOT NULL)')
 const read=id=>JSON.parse(db.prepare('SELECT body FROM prefs WHERE id=?').get(id)?.body||'null')
 const write=(id,val)=>db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?)').run(id,JSON.stringify(val))
 const current=()=>read(1)
 const transaction=fn=>{
   db.exec('BEGIN IMMEDIATE')
   try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}
 }
 const update=(raw,restore=false,currentDock)=>transaction(()=>{
   const prior=read(2)
   if(restore&&!prior)throw Error('没有可恢复的快照')
   const cfg=restore?prior.cfg:parseConfig(raw)
   const old={cfg:current(),pins:shelf.pins()}
   const nextDock=cfg.dock===undefined?undefined:dockStyle(cfg.dock)
   if(nextDock)old.cfg.dock=dockStyle(currentDock)
   // Older exports did not specify blur. Keep the local value before comparing
   // so a repeat import cannot consume the previous undo snapshot.
   if(nextDock&&nextDock.blur===undefined&&old.cfg.dock.blur!==undefined)nextDock.blur=old.cfg.dock.blur
   const changed=nextDock&&JSON.stringify(old.cfg.dock)!==JSON.stringify(nextDock)
   // Row 3 mirrors only explicit Dock saves, never unrelated pins or credentials.
   if(nextDock){
     const snapshot={schemaVersion:1,type:'dock',dock:nextDock}
     let existing
     try{existing=read(3)}catch{existing={type:'unknown'}}
     if(!existing||(existing.type==='dock'&&existing.schemaVersion===1&&JSON.stringify(existing)!==JSON.stringify(snapshot)))write(3,snapshot)
   }
   if(restore&&Array.isArray(prior.pins)){
     if(!Array.isArray(prior.afterPins))throw Error('旧版快照缺少导入后的目录清单，无法安全撤销。请在文件页手动核对固定目录。')
     const index=rows=>new Map(rows.map(p=>[p.path,p.token]))
     const before=index(prior.pins),after=index(prior.afterPins),live=index(old.pins)
     const remove=db.prepare('DELETE FROM pins WHERE path=? AND token IS ?')
     const add=db.prepare('INSERT INTO pins(path,token) VALUES(?,?)')
     for(const path of new Set([...after.keys(),...before.keys()])){
       const previous=before.get(path),applied=after.get(path),current=live.get(path)
       if(previous===applied||current===previous)continue
       if(current!==applied)throw Error('导入的目录已重新固定，无法安全撤销。已保留当前配置。')
       if(after.has(path))remove.run(path,applied)
       if(before.has(path))add.run(path,previous)
     }
   }else if(cfg.pins){
     const known=new Set(old.pins.map(p=>p.path))
     for(const path of cfg.pins){
       if(known.has(path))continue
       try{
         const dir=shelf.pin(path)
         known.add(dir)
       }catch(e){
         if(!['ENOENT','ENOTDIR','EACCES','EPERM'].includes(e.code)&&e.message!=='目标必须是目录')throw e
         db.prepare('INSERT OR IGNORE INTO pins VALUES(?,?)').run(path,null)
       }
     }
   }
   const afterPins=shelf.pins()
   const pinsChanged=JSON.stringify(old.pins)!==JSON.stringify(afterPins)
   if(!changed&&old.cfg.mode===cfg.mode&&old.cfg.delay===cfg.delay&&!pinsChanged)return
   if(!pinsChanged)old.pins=null
   else old.afterPins=afterPins
   if(!changed)delete old.cfg.dock
   write(2,old)
   write(1,{schemaVersion:1,mode:cfg.mode,delay:cfg.delay})
   return nextDock
 })
 return {current,hasBackup:()=>!!read(2),update,
   init:mode=>{if(!current())write(1,{schemaVersion:1,mode:mode==='classic'?'classic':'glass',delay:160})}}
}
