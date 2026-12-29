const path=require('node:path')
module.exports=async function access({id,locate,core,shell,confirm}){
 if(!Number.isSafeInteger(id))throw Error('无效编号')
 async function read(){
   const row=(await core.request({op:'list'})).rows.find(r=>r.id===id)
   if(!row||row.availability!=='可用')throw Error('引用失效或文件已变化，请重新添加')
   return row
 }
 const row=await read()
 if(locate){shell.showItemInFolder(row.path);return}
 const ext=path.extname(row.path).toLowerCase()
 let detail=row.path
 if(ext==='.lnk'){
   const link=shell.readShortcutLink(row.path)
   if(!link.target)throw Error('无法识别快捷方式目标')
   detail+='\n目标：'+link.target+'\n参数：'+(link.args||'无')
 }
 if(!['.txt','.png','.jpg','.jpeg','.pdf','.webp','.gif','.bmp','.mp4','.mp3'].includes(ext)){
   if(!await confirm(detail+'\n仅打开你信任的文件。'))return
   const again=await read()
   if(again.path!==row.path||again.stamp!==row.stamp)throw Error('文件已变化')
 }
 const error=await shell.openPath(row.path)
 if(error)throw Error(error)
 return row.path
}
