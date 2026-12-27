import {isAbsolute,normalize} from 'node:path'
import {statSync} from 'node:fs'
const max=65536
export function parseConfig(raw){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>max)throw Error('配置超过 64 KB')
 const o=JSON.parse(raw)
 if(o?.schemaVersion!==1)throw Error('不支持此配置版本')
 if(Object.keys(o).some(k=>!['schemaVersion','mode','delay','pins'].includes(k))||
   !['classic','glass'].includes(o.mode)||![160,320,500].includes(o.delay))throw Error('配置字段无效')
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
   try{fn();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
 }
 const update=(raw,restore=false)=>transaction(()=>{
   const prior=read(2)
   if(restore&&!prior)throw Error('没有可恢复的快照')
   const cfg=restore?prior.cfg:parseConfig(raw)
   const old={cfg:current(),pins:shelf.pins()}
   if(restore){
     db.exec('DELETE FROM pins')
     for(const p of prior.pins)db.prepare('INSERT INTO pins VALUES(?,?)').run(p.path,p.token)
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
   if(old.cfg.mode===cfg.mode&&old.cfg.delay===cfg.delay&&
      JSON.stringify(old.pins)===JSON.stringify(shelf.pins()))return
   write(2,old)
   write(1,{schemaVersion:1,mode:cfg.mode,delay:cfg.delay})
 })
 return {current,hasBackup:()=>!!read(2),update,
   init:mode=>{if(!current())write(1,{schemaVersion:1,mode:mode==='classic'?'classic':'glass',delay:160})}}
}
