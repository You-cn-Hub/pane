import {parentPort,workerData} from 'node:worker_threads'
import {Shelf} from '../shelf.mjs'
import {isAbsolute} from 'node:path'
import {plan} from './conflicts.mjs'
import {settings,preview} from './config.mjs'
const shelf=new Shelf(workerData.home),prefs=settings(shelf)
let pending
function execute({op,paths=[],target,ids=[],mode,raw,currentDock,token,choice,interactive=false}){
  const errors=[],added=[]
  let appliedDock,results=[],prompt=null,skipped=0,notice=''
  if(!Array.isArray(ids)||!ids.every(Number.isSafeInteger))throw Error('编号无效')
  if(!Array.isArray(paths)||!paths.every(p=>typeof p==='string'&&isAbsolute(p)))throw Error('路径无效')
  if(op==='ai-shelf')return {rows:shelf.list()}
  prefs.init(mode)
  if(op!=='resolve')pending=null
  const getPin=()=>{
    if(!shelf.pins().some(p=>p.path===target&&p.token))throw Error('请先固定有效目的地')
    return target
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
    results=shelf.send(target,batch,undefined,interactive)
  }
  switch(op){
    case 'list':break
    case 'preview':return preview(shelf,raw)
    case 'apply':appliedDock=prefs.update(raw,false,currentDock);notice='已保存配置，上一份设置已备份';break
    case 'restore':appliedDock=prefs.update(null,true,currentDock);notice='已恢复上一次配置';break
    case 'pin':shelf.pin(paths[0]);break
    case 'unpin':shelf.db.prepare('DELETE FROM pins WHERE path=?').run(target);break
    case 'remove':for(const id of ids)shelf.remove(id);break
    case 'review':for(const id of ids)shelf.dismissInterrupted(id);break
    case 'send':send(ids);break
    case 'resolve':{
      if(!pending||pending.token!==token||!['keep','skip','cancel'].includes(choice))throw Error('操作已失效')
      const p=pending;pending=null
      if(choice==='cancel'){notice='已取消，文件仍在暂存架';break}
      const skip=new Set(choice==='skip'?p.conflicts.map(c=>c.id):[])
      skipped=skip.size
      results=shelf.send(p.target,p.ids.filter(i=>!skip.has(i)),undefined,choice==='skip')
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
  return {pins:pins.map(p=>p.path),disabled:pins.filter(p=>!p.token).map(p=>p.path),rows:shelf.list(),
    results,added,errors,prompt,skipped,notice,appliedDock,cfg:prefs.current(),hasBackup:prefs.hasBackup()}
}
parentPort.on('message',msg=>{
  try{parentPort.postMessage({value:execute(msg)})}
  catch(e){parentPort.postMessage({error:e.code||e.message})}
})
