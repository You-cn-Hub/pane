import { DatabaseSync } from 'node:sqlite'
import { join, dirname, parse, resolve } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline/promises'

function version(s){return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/')}
function digest(path,signal,expected) {
  if(signal?.aborted)signal.throwIfAborted()
  const fd=fs.openSync(path,'r')
  try {
    const check=()=>{
      const stat=fs.fstatSync(fd,{bigint:true})
      if(!stat.isFile()||version(stat)!==expected)throw Error('校验期间文件已变化')
    }
    check()
    const hash=createHash('sha256'), buf=Buffer.allocUnsafe(1024*1024)
    let n
    while ((n=fs.readSync(fd,buf,0,buf.length,null))) {if(signal?.aborted)signal.throwIfAborted();hash.update(buf.subarray(0,n))}
    check()
    return hash.digest('hex')
  } finally { fs.closeSync(fd) }
}
export function inspect(path) {
  const s=fs.lstatSync(path,{bigint:true})
  if(!s.isFile()) throw Error('仅支持普通文件')
  return {stamp:version(s), bytes:Number(s.size)}
}
function folder(path) {
  const dir=fs.realpathSync.native(path)
  if(!fs.statSync(dir).isDirectory()) throw Error('目标必须是目录')
  return dir
}
export function identity(path) {
  const s=fs.statSync(path,{bigint:true})
  return s.dev+'/'+s.ino
}
function errorText(e) {return e.code || e.message}

export class Shelf {
  constructor(home=join(homedir(),'.pane-next-preview')) {
    fs.mkdirSync(home,{recursive:true,mode:0o700})
    this.db=new DatabaseSync(join(home,'shelf.db'))
    this.db.exec(`
      PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS pins(path TEXT PRIMARY KEY, token TEXT);
      CREATE TABLE IF NOT EXISTS items(
        id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT UNIQUE, stamp TEXT, bytes INTEGER,
        state TEXT DEFAULT 'ready', reason TEXT DEFAULT '', output TEXT DEFAULT '',
        batch TEXT DEFAULT '', attempts INTEGER DEFAULT 0);
    `)
  }
  close(){this.db.close()}
  pins(){return this.db.prepare('SELECT * FROM pins ORDER BY rowid').all()}
  availablePin(pin){
    try{
      return !!pin?.token&&folder(pin.path)===pin.path&&identity(pin.path)===pin.token
    }catch{return false}
  }
  pin(path){
    const dir=folder(path)
    this.db.prepare('INSERT OR REPLACE INTO pins VALUES (?,?)').run(dir,identity(dir))
    return dir
  }
  add(path){
    if(fs.lstatSync(path).isSymbolicLink()) throw Error('请直接选择源文件')
    const src=fs.realpathSync.native(path), {stamp,bytes}=inspect(src)
    this.db.prepare('INSERT OR IGNORE INTO items(path,stamp,bytes) VALUES(?,?,?)').run(src,stamp,bytes)
    return this.db.prepare('SELECT id FROM items WHERE path=?').get(src).id
  }
  changed(id){
    const row=this.db.prepare("SELECT * FROM items WHERE id=? AND state IN ('ready','failed')").get(id)
    if(!row)throw Error('仅能更新待投递或失败的引用')
    const now=inspect(row.path)
    if(fs.realpathSync.native(row.path)!==row.path)throw Error('路径已重定向，请重新添加')
    if(now.stamp===row.stamp)throw Error('文件没有变化，请刷新列表')
    return {id,path:row.path,previous:row.stamp,oldBytes:row.bytes,...now}
  }
  renew(expected){
    this.db.exec('BEGIN IMMEDIATE')
    try{
      const now=this.changed(expected.id)
      if(expected.path!==now.path||expected.previous!==now.previous||expected.stamp!==now.stamp)
        throw Error('文件再次变化，请重新核对')
      // Allocate a fresh ID so queued operations cannot use the previous approval.
      if(this.remove(now.id)!==1)throw Error('引用已变化')
      const result=this.db.prepare('INSERT INTO items(path,stamp,bytes) VALUES(?,?,?)').run(now.path,now.stamp,now.bytes)
      this.db.exec('COMMIT')
      return result.lastInsertRowid
    }catch(error){this.db.exec('ROLLBACK');throw error}
  }
  remove(id){return this.db.prepare('DELETE FROM items WHERE id=? AND state != ?').run(id,'sending').changes}
  interrupted(id){
    const item=this.db.prepare("SELECT * FROM items WHERE id=? AND state='sending'").get(id)
    if(!item)throw Error('中断记录已变化，请刷新')
    const intent=this.db.prepare('SELECT * FROM delivery_intent WHERE item=?').get(id)
    const pin=intent&&this.pins().find(p=>p.path===intent.destination&&p.token===intent.token)
    const info={id,path:item.path,output:item.output,batch:item.batch,stamp:item.stamp,dir:intent?.destination,token:intent?.token}
    const hold={...info,action:'hold'}
    if(!pin||intent.stamp!==item.stamp||!this.availablePin(pin)||!item.batch)return hold
    try{
      if(item.partName){
        if(!/^[.]pane-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.]part$/.test(item.partName))return hold
        const part=join(pin.path,item.partName)
        // A name records intent, never ownership. Do not follow or remove a leftover.
        try{fs.lstatSync(part);return {...hold,part}}
        catch(e){if(e.code!=='ENOENT')return {...hold,part}}
      }
      const valid=()=>fs.realpathSync.native(item.path)===item.path&&inspect(item.path).stamp===item.stamp
      if(!valid())return hold
      if(item.output){
        if(dirname(item.output)!==pin.path)return hold
        try{fs.lstatSync(item.output)}catch(e){if(e.code==='ENOENT')return {...info,action:'ready'};throw e}
        // A matching name or digest by itself cannot establish publication.
        const stamp=inspect(item.output).stamp
        if(!item.outputStamp||fs.realpathSync.native(item.output)!==item.output||
          stamp.split('/').slice(0,4).join('/')!==item.outputStamp.split('/').slice(0,4).join('/')||
          digest(item.output,null,stamp)!==digest(item.path,null,item.stamp)||!valid()||!this.availablePin(pin)||inspect(item.output).stamp!==stamp)return hold
        return {...info,action:'done',outputStamp:stamp}
      }
      return {...info,action:'ready'}
    }catch{return hold}
  }
  recover(expected){
    const actual=this.interrupted(expected.id)
    if(actual.action==='hold'||JSON.stringify(expected)!==JSON.stringify(actual))throw Error('文件或目录已变化，请重新核对')
    const result=this.db.prepare(`UPDATE items SET state=?,reason='',output=?,outputStamp=?
      WHERE id=? AND state='sending' AND batch=? AND stamp=? AND output=?`).run(
      actual.action,actual.action==='done'?actual.output:'',actual.outputStamp||null,
      actual.id,actual.batch,actual.stamp,actual.output)
    if(result.changes!==1)throw Error('中断记录已变化，请刷新')
    return actual.action
  }
  dismissInterrupted(id){
    return this.db.prepare("DELETE FROM items WHERE id=? AND state='sending'").run(id).changes
  }
  list(ids){
    let rows
    if(ids===undefined)rows=this.db.prepare('SELECT * FROM items ORDER BY id').all()
    else{
      const lookup=this.db.prepare('SELECT * FROM items WHERE id=?')
      rows=[]
      for(const id of new Set(ids)){
        const item=lookup.get(id)
        if(item)rows.push(item)
      }
    }
    return rows.map(row=>{
      let availability='可用'
      try {if(inspect(row.path).stamp!==row.stamp) availability='已变化'}
      catch {availability='不可用'}
      return {...row,availability}
    })
  }
  locateCopy(id){
    const row=this.db.prepare("SELECT * FROM items WHERE id=? AND state='done'").get(id)
    if(!row?.outputStamp||!row.output)throw Error('没有可核对的副本记录')
    const dir=dirname(row.output)
    const pin=this.pins().find(p=>p.path===dir)
    if(!this.availablePin(pin))throw Error('原目的地不可用，请核对固定目录')
    try{
      if(fs.realpathSync.native(row.output)===row.output&&inspect(row.output).stamp===row.outputStamp)return row.output
    }catch{}
    throw Error('副本已移动、修改或被替换，请手动核对目的地')
  }
  verifyPair(id,signal){
    const row=this.db.prepare("SELECT * FROM items WHERE id=? AND state='done'").get(id)
    if(!row?.outputStamp||!row.batch)throw Error('请先完成一次可核对的复制')
    const source=row.path,copy=this.locateCopy(id)
    const src=identity(dirname(source)),dst=identity(dirname(copy))
    const check=()=>{
      signal?.throwIfAborted()
      const current=this.db.prepare("SELECT * FROM items WHERE id=? AND state='done'").get(id)
      if(!current||['path','stamp','bytes','output','outputStamp','batch'].some(k=>current[k]!==row[k])||
         identity(dirname(source))!==src||identity(dirname(copy))!==dst||this.locateCopy(id)!==copy||
         fs.realpathSync.native(source)!==source||inspect(source).stamp!==row.stamp||
         inspect(copy).bytes!==row.bytes||inspect(source).bytes!==row.bytes||
         fs.lstatSync(source).nlink!==1||fs.lstatSync(copy).nlink!==1||identity(source)===identity(copy))
        throw Error('原件、副本或目录已变化，或文件包含多个链接')
    }
    check()
    const hash=digest(source,signal,row.stamp)
    check()
    if(hash!==digest(copy,signal,row.outputStamp))throw Error('原件与副本内容不同')
    check()
    return {source,copy,bytes:row.bytes,hash,batch:row.batch,src,dst}
  }
  send(dir,ids,signal,skipExisting=false,begin,preparation){
    const pin=this.db.prepare('SELECT * FROM pins WHERE path=?').get(dir)
    if(!pin) throw Error('请先固定目的地')
    if(!this.db.prepare('PRAGMA table_info(items)').all().some(c=>c.name==='outputStamp'))
      this.db.exec('ALTER TABLE items ADD COLUMN outputStamp TEXT')
    if(!this.db.prepare('PRAGMA table_info(items)').all().some(c=>c.name==='partName'))
      this.db.exec('ALTER TABLE items ADD COLUMN partName TEXT')
    const batch=preparation?.batch??randomUUID(), results=[]
    const claim=this.db.prepare("UPDATE items SET state='sending', batch=?, attempts=attempts+1, reason='',output='',outputStamp=NULL,partName=NULL WHERE id=? AND state IN ('ready','failed') RETURNING *")
    const selected=new Set(ids),reserved=new Set()
    const filenameKey=name=>process.platform==='win32'?name.toLowerCase():name
    // Interactive keep-both consent applies only to the IDs in the prompt.
    const approved=skipExisting instanceof Set?skipExisting:null
    if(selected.size>1&&(!skipExisting||approved?.size)){
      // A numbered fallback must not take another selected file's original name.
      const lookup=this.db.prepare("SELECT path FROM items WHERE id=? AND state IN ('ready','failed')")
      for(const id of selected){
        if(signal?.aborted)return results
        const row=lookup.get(id)
        if(row)reserved.add(filenameKey(parse(row.path).base))
      }
    }
    for(const id of selected){
      if(signal?.aborted||(begin&&!begin())) break
      const item=claim.get(batch,id)
      if(!item) continue
      let out='',reason='',stopped=false,tmp,owned=false,published=false,staged
      try {
        preparation?.validate(item)
        if(!this.availablePin(pin)) throw Error('目的地已变化，请重新固定')
        if(inspect(item.path).stamp!==item.stamp) throw Error('源文件已变化，请核对并更新引用')
        if(identity(dirname(item.path))===pin.token) throw Error('源文件已在目标目录')
        const space=fs.statfsSync(dir)
        if(space.bavail*space.bsize<item.bytes) throw Error('空间不足')
        const partName='.pane-'+randomUUID()+'.part'
        tmp=join(dir,partName)
        const logged=this.db.prepare("UPDATE items SET partName=? WHERE id=? AND state='sending' AND batch=?").run(partName,id,batch)
        if(logged.changes!==1)throw Error('投递记录已变化')
        if(signal?.aborted)signal.throwIfAborted()
        fs.copyFileSync(item.path,tmp,fs.constants.COPYFILE_EXCL)
        owned=true
        const verifyTarget=()=>{
          if(!this.availablePin(pin))throw Error('目的地已变化，请重新固定')
        }
        verifyTarget()
        staged=inspect(tmp).stamp
        if(digest(tmp,signal,staged)!==digest(item.path,signal,item.stamp)||inspect(item.path).stamp!==item.stamp) throw Error('内容校验失败')
        const {name,ext}=parse(item.path)
        const mayNumber=approved?approved.has(id):!skipExisting
        for(let i=1;i<=10000;i++){
          signal?.throwIfAborted()
          const candidate=name+(i===1?'':' ('+i+')')+ext
          if(i>1&&reserved.has(filenameKey(candidate)))continue
          out=join(dir,candidate)
          // Avoid durable publication intents for names known to be occupied.
          // A free probe never authorizes replacement: linkSync stays exclusive.
          if(mayNumber){
            verifyTarget()
            if(fs.lstatSync(out,{throwIfNoEntry:false}))continue
          }
          this.db.prepare('UPDATE items SET output=?,outputStamp=? WHERE id=?').run(out,staged,id)
          verifyTarget()
          if(inspect(item.path).stamp!==item.stamp)throw Error('源文件已变化，请核对并更新引用')
          preparation?.validate(item)
          if(inspect(tmp).stamp!==staged)throw Error('临时文件已变化，已停止投递')
          if(signal?.aborted)signal.throwIfAborted()
          try {fs.linkSync(tmp,out);published=true;break}
          catch(e){
            if(e.code!=='EEXIST')throw e
            if(!mayNumber)throw Error('目标出现同名文件，已停止该项')
          }
        }
        if(!published) throw Error('重名过多')
      } catch(e){
        if(e===signal?.reason&&signal?.aborted)stopped=true
        else reason=errorText(e)
      }
      finally {
        if(owned) try {
          // A successful hard link changes ctime. Compare file identity after publication.
          if(!staged||!this.availablePin(pin))throw Error()
          const now=inspect(tmp).stamp
          if(published?now.split('/').slice(0,2).join('/')!==staged.split('/').slice(0,2).join('/'):now!==staged)throw Error()
          fs.unlinkSync(tmp)
          owned=false
        } catch {reason+=' 临时文件未清理，请核对原目的地中的 '+parse(tmp).base}
      }
      let outputStamp=null
      if(published)try{
        const stamp=inspect(out).stamp
        if(this.availablePin(pin)&&fs.realpathSync.native(out)===out&&
           fs.realpathSync.native(item.path)===item.path&&inspect(item.path).stamp===item.stamp&&stamp.split('/').slice(0,4).join('/')===staged.split('/').slice(0,4).join('/'))outputStamp=stamp
      }catch{}
      // Once linked, retrying can duplicate a delivered file. Retain publication evidence for review.
      let unresolved=owned
      if(tmp&&!published&&!owned&&this.availablePin(pin)){
        try{unresolved=!!fs.lstatSync(tmp,{throwIfNoEntry:false})}catch{unresolved=true}
      }
      // Standalone callers without a recovery intent cannot review an unpublished item.
      const reviewable=unresolved&&this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='delivery_intent'").get()&&
        this.db.prepare('SELECT 1 FROM delivery_intent WHERE item=? AND stamp=? AND destination=? AND token=?').get(id,item.stamp,dir,pin.token)
      const state=reviewable?'sending':published?(outputStamp&&!unresolved?'done':'sending'):stopped&&!reason&&!unresolved?'ready':'failed'
      if(unresolved&&!owned)reason+=' 临时路径待核对'
      if(state==='sending'&&!unresolved)reason='无法核实发布后的文件，请核对原件和副本。'+reason
      this.db.prepare('UPDATE items SET state=?,reason=?,output=?,outputStamp=?,partName=? WHERE id=?').run(state,reason,published?out:'',published?outputStamp||staged:null,unresolved?parse(tmp).base:null,id)
      results.push({id,state,output:published?out:'',reason})
    }
    return results
  }
}
const clean=s=>s.trim().replace(/^"(.*)"$/,'$1')
async function main(){
  const shelf=new Shelf(), rl=createInterface({input:process.stdin,output:process.stdout})
  const ask=async q=>clean(await rl.question(q))
  try {
    while(true){
      const pins=shelf.pins(), rows=shelf.list()
      console.log('\nPane Next  /  复制投递   ·   '+rows.length+' 个文件   ·   '+new Set(rows.map(r=>dirname(r.path))).size+' 个来源   ·   '+rows.reduce((n,r)=>n+r.bytes,0)+' 字节')
      pins.forEach((p,i)=>console.log('目标 '+(i+1),p.path))
      const labels={ready:'待发送',failed:'失败',done:'完成',sending:'进行中或中断，请核对'}
      for(const r of rows) console.log(r.id,labels[r.state],r.availability,r.path,new Date(Number(r.stamp.split('/')[3])/1e6).toLocaleString(),r.output,r.reason)
      const op=await ask('1 固定目录  2 添加文件  3 复制  4 移除引用  5 核对中断项  0 退出 > ')
      try {
        if(op==='0') break
        if(op==='1') {const dir=await ask('目标目录 > ');if(dir) shelf.pin(dir)}
        if(op==='2') {
          while(true){
            const path=await ask('文件路径（每次一个，空行结束）> ')
            if(!path) break
            try { console.log('架上编号',shelf.add(path)) } catch(e){console.log(errorText(e))}
          }
        }
        if(op==='4') console.log('移除记录数',shelf.remove(Number(await ask('编号 > '))))
        if(op==='5'){
          const id=Number(await ask('中断项编号 > '))
          const item=rows.find(r=>r.id===id && r.state==='sending')
          if(!item) continue
          console.log(item.path,'→',item.output||'尚无目标文件名')
          if(await ask('确认其他实例均已退出、已人工检查目标文件后，输入 clear 仅移除记录 > ')==='clear')
            shelf.dismissInterrupted(id)
        }
        if(op==='3'){
          const pin=pins[Number(await ask('目标编号 > '))-1]
          if(!pin) continue
          const selection=await ask('文件编号用空格分隔，* 选择全部待发送和失败项 > ')
          const ids=new Set(selection.split(/\s+/).map(Number))
          const chosen=rows.filter(r=>['ready','failed'].includes(r.state)&&(selection==='*'||ids.has(r.id)))
          if(!chosen.length) continue
          for(const r of chosen) console.log(r.path)
          if(await ask('复制 '+chosen.length+' 项到 '+pin.path+'，重名自动保留两份。输入 y 确认 > ')==='y')
            console.table(shelf.send(pin.path,chosen.map(r=>r.id)))
        }
      }catch(e){console.log('操作失败',errorText(e))}
    }
  } finally {rl.close();shelf.close()}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) await main()
