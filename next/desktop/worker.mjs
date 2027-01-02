import {parentPort,workerData} from 'node:worker_threads'
import {preparePair,pendingPairs} from './transfer.mjs'
import * as moves from './relocate.mjs'
import {Shelf} from '../shelf.mjs'
import {isAbsolute,dirname as dirOf} from 'node:path'
import {plan} from './conflicts.mjs'
import {settings,preview} from './config.mjs'
const shelf=new Shelf(workerData.home),prefs=settings(shelf)
// Persist intent before claiming files. A claimed-but-interrupted row requires manual review.
shelf.db.exec('CREATE TABLE IF NOT EXISTS delivery_intent(item INTEGER PRIMARY KEY,stamp TEXT,destination TEXT,token TEXT)')
const record=shelf.db.prepare("INSERT OR REPLACE INTO delivery_intent SELECT i.id,i.stamp,p.path,p.token FROM items i,pins p WHERE i.id=? AND p.path=? AND i.state IN ('ready','failed')")
const forget=shelf.db.prepare('DELETE FROM delivery_intent WHERE item=?')
const forgetAt=shelf.db.prepare('DELETE FROM delivery_intent WHERE item=? AND destination=?')
const prune=shelf.db.prepare("DELETE FROM delivery_intent WHERE NOT EXISTS (SELECT 1 FROM items i WHERE i.id=delivery_intent.item AND i.stamp=delivery_intent.stamp AND i.state IN ('ready','failed','sending'))")
const remaining=shelf.db.prepare("SELECT i.id,d.destination FROM delivery_intent d JOIN items i ON i.id=d.item AND i.stamp=d.stamp JOIN pins p ON p.path=d.destination AND p.token=d.token WHERE i.state IN ('ready','failed')")
// Reconcile a completed rename after an unexpected exit, without moving anything.
for(const row of shelf.db.prepare("SELECT * FROM items WHERE state IN ('moving','returning')").all()){
  try{moves.finish(shelf,row)}catch{} // uncertain entries stay locked for manual review
}
function rows(){
  prune.run()
  const items=shelf.list()
  const pairs=pendingPairs(shelf)
  for(const row of items)if(pairs.has(row.id))row.keepBoth=true
  const targets=new Map(remaining.all().map(r=>[r.id,r.destination]))
  for(const row of items)if(row.availability==='可用'&&targets.has(row.id))row.resumeTo=targets.get(row.id)
  return items
}
pendingPairs(shelf)
let pending
function cancellation(flag){
  if(!flag)return
  return {
    reason:new Error('已停止'),
    get aborted(){return Atomics.load(flag,0)!==0},
    throwIfAborted(){if(this.aborted)throw this.reason}
  }
}
function execute({op,paths=[],target,ids=[],mode,raw,currentDock,token,choice,interactive=false,flag,expected,undo}){
  const errors=[],added=[]
  let appliedDock,pinned,results=[],prompt=null,skipped=0,notice=''
  if(!Array.isArray(ids)||!ids.every(Number.isSafeInteger))throw Error('编号无效')
  if(!Array.isArray(paths)||!paths.every(p=>typeof p==='string'&&isAbsolute(p)))throw Error('路径无效')
  if(op==='verify-pin'){
    const pin=shelf.pins().find(p=>p.path===target)
    if(!shelf.availablePin(pin))throw Error('目录不可用或已变化，请重新固定')
    return true
  }
  if(op==='previewMove')return moves.preview(shelf,ids[0],target,undo===true,true)
  if(op==='verifyPair'){
    if(ids.length!==1)throw Error('请单选一个已完成项')
    const signal=cancellation(flag)
    const id=ids[0]
    if(typeof token!=='string'||!token||shelf.db.prepare("SELECT batch FROM items WHERE id=? AND state='done'").get(id)?.batch!==token)
      throw Error('复制批次已变化，请刷新')
    const proof=shelf.verifyPair(id,signal)
    if(proof.batch!==token)throw Error('复制批次已变化，请刷新')
    signal?.throwIfAborted()
    const reviewed=shelf.db.prepare("DELETE FROM pending_pairs WHERE item=? AND batch=? AND EXISTS (SELECT 1 FROM items WHERE id=? AND batch=? AND state='done')").run(id,token,id,token).changes===1
    return {...proof,reviewed}
  }
  if(op==='locateCopy')return shelf.locateCopy(ids[0])
  if(op==='interrupted')return shelf.interrupted(ids[0])
  if(op==='changed')return shelf.changed(ids[0])
  if(op==='ai-shelf')return {rows:shelf.list()}
  prefs.init(mode)
  if(op!=='resolve')pending=null
  const getPin=()=>{
    if(!shelf.pins().some(p=>p.path===target&&shelf.availablePin(p)))throw Error('请先固定有效目的地')
    return target
  }
  function copy(dir,batch,skipExisting,skippedIds=[]){
    const unique=[...new Set(batch)]
    shelf.db.exec('BEGIN IMMEDIATE')
    try{
      for(const id of skippedIds)forgetAt.run(id,dir)
      for(const id of unique)record.run(id,dir)
      shelf.db.exec('COMMIT')
    }catch(e){shelf.db.exec('ROLLBACK');throw e}
    if(!flag)return shelf.send(dir,unique,undefined,skipExisting)
    let index=0,last=-Infinity
    const signal=cancellation(flag)
    const result=shelf.send(dir,unique,signal,skipExisting,()=>{
      if(Atomics.load(flag,0))return false
      const now=performance.now()
      index++
      if(now-last>=100||index===unique.length){
        last=now
        parentPort.postMessage({progress:{index,total:unique.length}})
      }
      return true
    })
    const pendingCount=unique.length-result.filter(r=>r.state==='done').length
    if(signal.aborted&&pendingCount)notice='已停止，剩余 '+pendingCount+' 项未完成'
    return result
  }
  function send(batch){
    getPin()
    if(interactive){
      const p=plan(shelf,target,batch)
      if(p.conflicts.length){
        pending=p
        prompt={token:p.token,target,conflicts:p.conflicts}
        return
      }
    }
    results=copy(target,batch,interactive)
  }
  switch(op){
    case 'list':break
    case 'preview':return preview(shelf,raw)
    case 'apply':appliedDock=prefs.update(raw,false,currentDock);notice='已保存配置，上一份设置已备份';break
    case 'restore':appliedDock=prefs.update(null,true,currentDock);notice='已恢复上一次配置';break
    case 'pin':pinned=shelf.pin(paths[0]);break
    case 'unpin':shelf.db.prepare('DELETE FROM delivery_intent WHERE destination=?').run(target);shelf.db.prepare('DELETE FROM pins WHERE path=?').run(target);break
    case 'remove':for(const id of ids)if(shelf.remove(id))forget.run(id);break
    case 'preparePair':{
      const plan=expected.plan
      const current=moves.preview(shelf,plan.id,dirOf(plan.to),false,true)
      if(!current.keepBoth||JSON.stringify(expected)!==JSON.stringify(current))throw Error('文件已变化，请重新确认')
      const signal=cancellation(flag)
      if(flag)parentPort.postMessage({progress:{index:1,total:1}})
      results=preparePair(shelf,plan,true,signal)
      if(results[0]?.state==='done')notice='已复制，原件保留。可在定位窗口核对双份'
      else if(signal?.aborted)notice='已停止，原件保留'
      else notice='未确认完成，请核对两处文件'
      break
    }
    case 'relocate':
      moves.relocate(shelf,expected)
      forget.run(expected.id)
      notice=expected.undo?'已移回原目录':'已移动原件，可在文件行撤销'
      break
    case 'renew':
      shelf.renew(expected)
      notice='已更新引用，请重新勾选后复制'
      break
    case 'review':
      if(expected&&shelf.interrupted(expected.id).batch!==expected.batch)throw Error('投递已变化')
      for(const id of ids)shelf.dismissInterrupted(id)
      notice='已移除中断记录，原件和目标文件保留'
      break
    case 'recover':
      notice=shelf.recover(expected)==='done'?'已核对并标为完成':'已恢复待投递，请在原目的地选择未完成项'
      break
    case 'send':send(ids);break
    case 'resolve':{
      if(!pending||pending.token!==token)throw Error('操作已失效')
      const p=pending;pending=null
      const selected=Array.isArray(choice)?new Set(choice):null
      if(selected){
        const allowed=new Set(p.conflicts.map(c=>c.id))
        if(!selected.size||selected.size>=allowed.size||selected.size!==choice.length||choice.some(id=>!allowed.has(id)))
          throw Error('重名选择无效')
      }else if(!['keep','skip','cancel'].includes(choice))throw Error('操作已失效')
      if(choice==='cancel'){notice='已取消，文件仍在暂存架';break}
      const pin=shelf.pins().find(row=>row.path===p.target)
      if(!shelf.availablePin(pin)||plan(shelf,p.target,p.ids).snapshot!==p.snapshot)
        throw Error('源文件或目的地已变化，请重新选择并核对重名项')
      const skip=new Set(p.conflicts.filter(c=>selected?!selected.has(c.id):choice==='skip').map(c=>c.id))
      skipped=skip.size
      const approved=new Set(p.conflicts.filter(c=>!skip.has(c.id)).map(c=>c.id))
      results=copy(p.target,p.ids.filter(i=>!skip.has(i)),approved,skip)
      break
    }
    case 'drop':
      if(target)getPin()
      for(const path of new Set(paths)){
        try{added.push(shelf.add(path))}catch(e){errors.push(e.code||e.message)}
      }
      if(target)send(added)
      break
    default:throw Error('未知请求')
  }
  const pins=shelf.pins()
  return {pins:pins.map(p=>p.path),disabled:pins.filter(p=>!shelf.availablePin(p)).map(p=>p.path),rows:rows(),
    results,added,errors,pinned,prompt,skipped,notice,appliedDock,cfg:prefs.current(),hasBackup:prefs.hasBackup()}
}
parentPort.on('message',msg=>{
  try{parentPort.postMessage({value:execute(msg)})}
  catch(e){parentPort.postMessage({error:e.code||e.message})}
})
