// A preparation can publish a verified copy. No state here authorizes source removal.
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {identity,inspect} from '../shelf.mjs'

function init(shelf){
  shelf.db.exec('CREATE TABLE IF NOT EXISTS pending_pairs(item INTEGER PRIMARY KEY,batch TEXT NOT NULL)')
}
function checkFiles(shelf,plan){
  const {from,to,src,dst,stamp}=plan
  const dir=path.dirname(to)
  if(!path.isAbsolute(from)||!path.isAbsolute(to)||path.basename(from)!==path.basename(to)||
    fs.realpathSync.native(from)!==from||fs.lstatSync(from).nlink!==1||inspect(from).stamp!==stamp||
    identity(path.dirname(from))!==src||src===dst||
    !shelf.pins().some(p=>p.path===dir&&p.token===dst&&shelf.availablePin(p)))
    throw Error('文件或目录已变化，请重新核对')
  if(fs.lstatSync(to,{throwIfNoEntry:false})||
    shelf.db.prepare('SELECT id FROM items WHERE path=? COLLATE NOCASE').get(to))
    throw Error('目标同名或已有引用，未覆盖')
}
export function previewPair(shelf,id,dir){
  const row=shelf.db.prepare("SELECT * FROM items WHERE id=? AND state IN ('ready','failed')").get(id)
  if(!row||!path.isAbsolute(dir))throw Error('请单选可用的文件和固定目录')
  const {path:from,stamp,attempts}=row
  const plan={id,from,to:path.join(dir,path.basename(from)),stamp,attempts,src:identity(path.dirname(from)),dst:identity(dir)}
  checkFiles(shelf,plan)
  return plan
}
export function preparePair(shelf,plan,approved,signal){
  if(approved!==true||signal?.aborted)return []
  const {id,from,to,stamp,dst,attempts}=plan
  const dir=path.dirname(to)
  if(JSON.stringify(previewPair(shelf,id,dir))!==JSON.stringify(plan))throw Error('准备请求已失效')
  init(shelf)
  const batch=randomUUID()
  shelf.db.exec('BEGIN IMMEDIATE')
  try{
    shelf.db.prepare('INSERT OR REPLACE INTO delivery_intent(item,stamp,destination,token) VALUES(?,?,?,?)').run(id,stamp,dir,dst)
    shelf.db.prepare('INSERT OR REPLACE INTO pending_pairs VALUES(?,?)').run(id,batch)
    shelf.db.exec('COMMIT')
  }catch(e){shelf.db.exec('ROLLBACK');throw e}
  return shelf.send(dir,[id],signal,true,null,{batch,validate(item){
    if(item.path!==from||item.stamp!==stamp||item.attempts!==attempts+1)throw Error('引用已变化')
    checkFiles(shelf,plan)
  }})
}
export function pendingPairs(shelf){
  init(shelf)
  const valid="SELECT 1 FROM items i WHERE i.id=pending_pairs.item AND i.batch=pending_pairs.batch AND i.state IN ('sending','done')"
  shelf.db.exec('DELETE FROM pending_pairs WHERE NOT EXISTS ('+valid+')')
  return new Map(shelf.db.prepare('SELECT * FROM pending_pairs').all().map(r=>[r.item,r.batch]))
}
