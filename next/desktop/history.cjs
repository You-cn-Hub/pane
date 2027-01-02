'use strict'
const path=require('node:path'),fs=require('node:fs'),{DatabaseSync}=require('node:sqlite')
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline')
const {createHash}=require('node:crypto')
function parseNames(value){
 if(typeof value!=='string'||value.length>2048)throw Error('names')
 const names=new Set()
 for(const entry of value.split(/[;\r\n,，；]/)){
   const name=entry.trim().replace(/\.exe$/i,'').toLowerCase()
   if(!entry.trim())continue
   if(/\.exe$/i.test(name)||!/^[\p{L}\p{N}_. ()+-]{1,80}$/u.test(name)||/^[ .]|[ .]$/.test(name))throw Error('name')
   names.add(name)
 }
 if(names.size>32)throw Error('limit')
 return [...names]
}
function watch(receive,ready,fail,excluded){
 const child=spawn(path.join(__dirname,'ClipWatch.exe'),[],{windowsHide:true,env:{...process.env,PANE_CLIP_EXCLUDED:excluded.join(';')},stdio:['pipe','pipe','ignore']})
 child.stdin.on('error',()=>{})
 const timer=setTimeout(()=>{child.kill();fail()},8000)
 child.once('error',stop)
 child.once('exit',stop)
 function stop(){clearTimeout(timer);fail()}
 createInterface({input:child.stdout}).on('line',line=>{
   if(line==='READY'){clearTimeout(timer);ready()}
   else if(line.length<=940000&&/^[A-Za-z0-9+/]+=*$/.test(line))receive(Buffer.from(line,'base64').toString())
 })
 return ()=>{clearTimeout(timer);child.stdin.end();child.kill()}
}
function eligible(text){
 return typeof text==='string'&&text.length<=8192&&!!text.trim()&&!/[\0]|^\s*\d{4,8}\s*$|-----BEGIN .*PRIVATE KEY|(?:password|passwd|密码|验证码|口令|access_token|api[_-]?key|bearer)\s*[:=： ]|(?:sk-|ghp_|github_pat_)[\w-]{12,}/i.test(text)
}
function decode(raw){
 if(typeof raw!=='string')return
 if(raw.startsWith('\0files:')){
   const text=raw.slice(7),names=text.split('\r\n')
   if(text.length<=8192&&names.length<=32&&names.every(s=>/^[a-z]:\\[^\x00-\x1f:]{1,1021}$/i.test(s)))return {kind:'files',text}
   return
 }
 if(raw.startsWith('\0image:')){
   const text=raw.slice(7)
   if(text.length<=699052&&/^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(text))return {kind:'image',text}
   return
 }
 if(eligible(raw))return {kind:'text',text:raw}
}
function create({base,profile,storage,copy,notify,listen=watch,now=Date.now}){
 const dir=path.join(base,'Pane','History')
 const file=path.join(dir,createHash('sha256').update(profile.toLowerCase()).digest('hex')+'.db')
 let excluded=[],db,stop,generation=0,status='off',timer
 function init(){
   if(db)return
   if(!storage.isEncryptionAvailable())throw Error('encryption unavailable')
   fs.mkdirSync(dir,{recursive:true})
   if(fs.realpathSync.native(dir).toLowerCase()!==dir.toLowerCase())throw Error('directory')
   if(fs.existsSync(file)){
     const stat=fs.lstatSync(file)
     if(!stat.isFile()||stat.nlink!==1)throw Error('file')
   }
   const handle=new DatabaseSync(file)
   try{
     handle.exec("PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS clips(id INTEGER PRIMARY KEY AUTOINCREMENT,t INTEGER,star INTEGER DEFAULT 0,data BLOB); CREATE TABLE IF NOT EXISTS prefs(id INTEGER PRIMARY KEY,mode TEXT)")
     if(!handle.prepare("PRAGMA table_info(clips)").all().some(c=>c.name==='kind'))handle.exec("ALTER TABLE clips ADD COLUMN kind TEXT DEFAULT 'text'")
     handle.exec('CREATE TABLE IF NOT EXISTS exclusions(id INTEGER PRIMARY KEY,data BLOB)')
     const saved=handle.prepare('SELECT data FROM exclusions WHERE id=1').get()
     if(saved)excluded=parseNames(reveal(saved))
     db=handle
   }catch(e){handle.close();throw e}
   prune()
   timer=setInterval(()=>{try{prune()}catch{fault()}},60000)
   timer.unref()
 }
 function prune(cutoff=now()-7*86400000){db?.prepare('DELETE FROM clips WHERE star=0 AND t<=?').run(cutoff)}
 function halt(){generation++;stop?.();stop=null}
 function fault(){halt();status='error';notify()}
 function reveal(row){return storage.decryptString(Buffer.from(row.data))}
 function capture(raw){
   if(status!=='on')return
   const item=decode(raw)
   if(!item)return
   const {kind,text}=item
   try{
     prune()
     const row=db.prepare('SELECT data,kind FROM clips ORDER BY id DESC LIMIT 1').get()
     if(row&&row.kind===kind){
       try{if(reveal(row)===text)return}
       catch{if(!storage.isEncryptionAvailable())throw Error('storage unavailable')}
     }
     // Skip large image encryption when every image slot is protected.
     if(kind==='image'&&db.prepare("SELECT count(*) AS n FROM clips WHERE kind='image' AND star=1").get().n>=16)return
     const encrypted=storage.encryptString(text)
     db.exec('BEGIN IMMEDIATE')
     try{
       if(kind==='image'){
         const n=db.prepare("SELECT COUNT(*) AS n FROM clips WHERE kind='image'").get().n
         if(n>=16){
           const slot=db.prepare("SELECT id FROM clips WHERE kind='image' AND star=0 ORDER BY id LIMIT 1").get()
           if(!slot){db.exec('ROLLBACK');return}
           db.prepare('DELETE FROM clips WHERE id=?').run(slot.id)
         }
       }
       db.prepare('INSERT INTO clips(t,data,kind) VALUES(?,?,?)').run(now(),encrypted,kind)
       db.exec('DELETE FROM clips WHERE star=0 AND id NOT IN (SELECT id FROM clips WHERE star=0 ORDER BY id DESC LIMIT 200)')
       db.exec('COMMIT')
     }catch(e){
       if(db.isTransaction!==false)db.exec('ROLLBACK')
       throw e
     }
     notify()
   }catch{fault()}
 }
 function start(){
   halt()
   const key=generation
   status='starting'
   stop=listen(s=>{if(key===generation)capture(s)},()=>{if(key===generation){status='on';notify()}},()=>{if(key===generation)fault()},excluded)
 }
 try{
   if(fs.existsSync(file)){
     init()
     const mode=db.prepare('SELECT mode FROM prefs WHERE id=1').get()?.mode
     if(mode==='on')start()
     if(mode==='paused')status='paused'
   }
 }catch{fault()}
 function run(op,id){
   if(op==='exclude'){
     const next=parseNames(id)
     init()
     const encrypted=storage.encryptString(next.join(';')||';')
     db.prepare('INSERT OR REPLACE INTO exclusions VALUES(1,?)').run(encrypted)
     excluded=next
     if(status==='on'||status==='starting')start()
   }
   if(['on','paused','off'].includes(op)){
     halt()
     status='off'
     if(db||op!=='off'){
       init()
       db.prepare('INSERT OR REPLACE INTO prefs VALUES(1,?)').run(op)
       if(op==='on')start()
       else status=op
     }
   }
   prune()
   if(op==='previewImage'){
     if(!Number.isSafeInteger(id))throw Error('invalid id')
     const image=db?.prepare("SELECT data FROM clips WHERE kind='image' AND id=?").get(id)
     if(!image)throw Error('expired')
     const text=reveal(image)
     if(!decode('\0image:'+text))throw Error('invalid image')
     return {id,text}
   }
   if(op==='clear')db?.exec('DELETE FROM clips WHERE star=0')
   else if(op==='erase')db?.exec('DELETE FROM clips')
   else if(['star','dropExpired','delete','copy'].includes(op)){
     if(!Number.isSafeInteger(id))throw Error('invalid id')
     const row=db.prepare('SELECT * FROM clips WHERE id=?').get(id)
     if(!row)throw Error('expired')
     if(op==='copy')copy(reveal(row),row.kind)
     if(op==='delete')db.prepare('DELETE FROM clips WHERE id=?').run(id)
     const cutoff=now()-7*86400000
     if(op==='dropExpired'){
       if(!row.star||row.t>cutoff)throw Error('stale')
       db.prepare('DELETE FROM clips WHERE id=? AND star=1 AND t<=?').run(id,cutoff)
     }
     if(op==='star'){
       if(row.star&&row.t<=cutoff)return {confirmDrop:id}
       if(!row.star&&db.prepare('SELECT count(*) AS n FROM clips WHERE star=1').get().n>=100)throw Error('full')
       db.prepare('UPDATE clips SET star=1-star WHERE id=?').run(id)
       prune(cutoff)
     }
   }
   const rows=db?db.prepare("SELECT id,kind,star,t,CASE WHEN kind!='image' THEN data END AS data FROM clips ORDER BY star DESC,id DESC").all().map(r=>{
     const meta={id:r.id,kind:r.kind,star:!!r.star,t:r.t}
     if(r.kind==='image')return meta
     try{return {...meta,text:reveal(r)}}
     catch{return {...meta,text:'',unreadable:true}}
   }):[]
   return {status,rows,excluded:excluded.slice()}
 }
 return {run,close(){halt();clearInterval(timer);db?.close();db=null}}
}
module.exports={create,eligible,decode}
