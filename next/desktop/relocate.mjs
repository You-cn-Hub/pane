import {previewPair} from './transfer.mjs'
import temporary from './temp.cjs'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {inspect,identity} from '../shelf.mjs'

const helper=fileURLToPath(new URL('Relocate.exe',import.meta.url))
const same=(a,b)=>a.toLowerCase()===b.toLowerCase()
function absent(file){
 try{fs.lstatSync(file);return false}catch(e){return e.code==='ENOENT'}
}
function permitted(file){
 const testRoot=temporary.root+path.sep
 const scratch=file.startsWith(testRoot)&&/^pane-(?:normal|suite|accept)-[a-f0-9-]{36}\\/.test(file.slice(testRoot.length))
 if(!scratch&&/\\AppData\\/i.test(file))return false
 if(process.platform!=='win32'||file.length>248||!/^[a-z]:\\/i.test(file)||
    /[:\u0000-\u001f]/.test(file.slice(2))||path.normalize(file)!==file||
    /(?:^|\\)(?:\.git|\.obsidian|PaneData|Windows|Program Files(?: \(x86\))?|ProgramData|Startup|10-原始源|90-归档|00-摩羯)(?:\\|$)/i.test(file)||
    /\.(?:exe|dll|sys|com|scr|msi|bat|cmd|ps1|lnk|vbs|url|hta|reg|js|cjs|mjs)$/i.test(file))return false
 return ![path.dirname(process.execPath),process.env.SystemRoot].some(root=>root&&file.toLowerCase().startsWith(root.toLowerCase()+path.sep))
}
function folderKey(dir){
 if(!same(fs.realpathSync.native(dir),dir)||!fs.lstatSync(dir).isDirectory())throw Error('目录被重定向')
 return identity(dir)
}
function fileKey(stamp){return stamp.split('/').slice(0,2).join('/')}
function signature(stamp){return stamp.split('/').slice(0,4).join('/')}
export function preview(shelf,id,target,undo=false,allowPreparation=false){
 const row=shelf.db.prepare('SELECT * FROM items WHERE id=?').get(id)
 if(!row||(undo?row.state!=='moved':!['ready','failed'].includes(row.state)))throw Error('请选择可移动的引用')
 const from=row.path,a=path.dirname(from)
 const b=undo?path.dirname(row.output):target
 if(!b||!path.isAbsolute(b)||same(a,b))throw Error('请先选择不同的目的地')
 const to=path.join(b,path.basename(from))
 if(!permitted(from)||!permitted(to))throw Error('当前仅支持本机普通文档，请改用复制')
 if(!same(path.parse(a).root,path.parse(b).root)){
   if(undo||!allowPreparation)throw Error('跨盘请使用复制，保留原件')
   return {keepBoth:true,plan:previewPair(shelf,id,b)}
 }
 const src=folderKey(a),dst=folderKey(b)
 if(src===dst||src.split('/')[0]!==dst.split('/')[0])throw Error('只允许在同一分区内移动')
 if(undo){
   if(dst!==row.outputStamp||to!==row.output)throw Error('原目录已变化，无法撤销')
 }else if(!shelf.pins().some(p=>p.path===b&&p.token===dst))throw Error('目的地已变化，请重新固定')
 if(inspect(from).stamp!==row.stamp||fs.lstatSync(from).nlink!==1||fs.realpathSync.native(from)!==from)throw Error('原件已变化或具有多个链接')
 if(!absent(to))throw Error('目标同名，未覆盖任何文件')
 if(shelf.db.prepare('SELECT id FROM items WHERE path=? COLLATE NOCASE').get(to))throw Error('目标路径已有暂存记录')
 return {id,from,to,src,dst,stamp:row.stamp,undo}
}
export function finish(shelf,row){
 // Recover metadata after interruption. Never issue a second filesystem move.
 if(!['moving','returning'].includes(row.state)||!permitted(row.path)||!permitted(row.output))return
 const undo=row.state==='returning'
 const old=absent(row.output)&&!absent(row.path)
 const moved=absent(row.path)&&!absent(row.output)
 if(!old&&!moved)return
 const file=moved?row.output:row.path
 if(!permitted(file)||fs.realpathSync.native(file)!==file)return
 const stamp=inspect(file).stamp
 if(signature(row.stamp)!==signature(stamp))return
 const kept=undo?old:moved
 const state=kept?'moved':'ready'
 const origin=kept?(moved?row.path:row.output):''
 const updated=shelf.db.prepare("UPDATE items SET state=?,path=?,stamp=?,output=?,outputStamp=?,reason='' WHERE id=? AND state=? AND stamp=?")
 updated.run(state,file,stamp,origin,kept?row.outputStamp:null,row.id,row.state,row.stamp)
 return moved?'complete':'unchanged'
}
export function relocate(shelf,expected){
 const {id,undo,from,to,src,dst,stamp}=expected
 if(JSON.stringify(expected)!==JSON.stringify(preview(shelf,id,path.dirname(to),undo)))throw Error('文件已变化，请重新确认')
 if(!shelf.db.prepare('PRAGMA table_info(items)').all().some(c=>c.name==='outputStamp'))shelf.db.exec('ALTER TABLE items ADD COLUMN outputStamp TEXT')
 const state=undo?'returning':'moving'
 const result=shelf.db.prepare("UPDATE items SET state=?,output=?,outputStamp=? WHERE id=? AND stamp=? AND path=? AND state IN ('ready','failed','moved')")
   .run(state,to,undo?dst:src,id,stamp,from)
 if(result.changes!==1)throw Error('引用已变化')
 const parts=stamp.split('/')
 const job=spawnSync(helper,[],{windowsHide:true,timeout:12000,stdio:'ignore',env:{
   ...process.env,PANE_MOVE_FROM:from,PANE_MOVE_TO:to,PANE_MOVE_SRC:src,PANE_MOVE_DST:dst,
   PANE_MOVE_FILE:fileKey(stamp),PANE_MOVE_SIZE:parts[2],PANE_MOVE_MTIME:parts[3]
 }})
 const done=finish(shelf,shelf.db.prepare('SELECT * FROM items WHERE id=?').get(id))
 if(done==='unchanged')throw Error(job.status===2?'文件占用、受保护或身份已变化，未移动':'移动失败，请检查目录权限及同名文件')
 if(!done)throw Error('路径发生变化，请手动核对两处文件')
}
