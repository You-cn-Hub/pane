'use strict'
const path=require('node:path')
const {BrowserWindow,ipcMain,screen,app,dialog,shell}=require('electron')
module.exports=function controller(owner,icon,showPane,placement,configure,webChanged,checkUpdate,previousEdge=()=>null,hotkey=()=>null,appearance=()=>null,fileKey=()=>null,sendTo=()=>null,shake=()=>null){
 let panel,seq=0,editing=false,upgrade,inspecting=false,lastSource,lastGroups
 ipcMain.on('control-editing',(e,value)=>{
   if(panel&&!panel.isDestroyed()&&e.senderFrame===panel.webContents.mainFrame)editing=value===true
 })
 const pending=new Map()
 function request(op,value){
   if(owner.isDestroyed())throw Error('Pane 已退出')
   const id=++seq
   return new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>{pending.delete(id);reject(Error('操作超时，请刷新'))},op==='export'?180000:15000)
     pending.set(id,result=>{clearTimeout(timer);resolve(result)})
     owner.webContents.send('control-job',id,op,value)
   })
 }
 ipcMain.on('control-reply',(e,id,result)=>{
   if(e.senderFrame!==owner.webContents.mainFrame)return
   pending.get(id)?.(result);pending.delete(id)
 })
 function open(route){
   function routeToPrevious(target){
     if(route!=='previous')return
     const send=()=>{if(panel===target&&!target.isDestroyed())target.webContents.send('control-previous')}
     if(target.webContents.isLoadingMainFrame())target.webContents.once('did-finish-load',send)
     else send()
   }
   if(panel&&!panel.isDestroyed()){
     if(panel.isMinimized())panel.restore()
     panel.show();panel.focus();routeToPrevious(panel);return
   }
   const area=screen.getDisplayMatching(owner.getBounds()).workArea
   const width=Math.min(932,area.width),height=Math.min(684,area.height)
   const current=panel=new BrowserWindow({title:'Pane · 设置终端',icon,show:false,width,height,
     x:area.x+Math.floor((area.width-width)/2),y:area.y+Math.floor((area.height-height)/2),
     minWidth:Math.min(720,width),minHeight:Math.min(510,height),autoHideMenuBar:true,backgroundColor:'#11151e',
     webPreferences:{preload:path.join(__dirname,'control-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
   current.setMenu(null)
   current.webContents.setWindowOpenHandler(()=>({action:'deny'}))
   current.webContents.on('will-navigate',e=>e.preventDefault())
   current.once('ready-to-show',()=>{if(!current.isDestroyed())current.show()})
   current.on('closed',()=>{if(panel===current){panel=null;editing=false;upgrade=null;lastSource=null;lastGroups=null}})
   if(route==='previous')current.webContents.once('did-finish-load',()=>{
     if(panel===current&&!current.isDestroyed())current.webContents.send('control-previous')
   })
   current.loadFile(path.join(__dirname,'control.html'))
 }
 ipcMain.on('control-open',(e,route)=>{if(e.senderFrame===owner.webContents.mainFrame)open(route)})
 ipcMain.handle('control-action',async(e,op,value)=>{
   if(!panel||e.senderFrame!==panel.webContents.mainFrame)return {error:'无效窗口'}
   try{
     if(op==='shake')return shake(value)
     if(op==='sendTo')return await sendTo(value)
     if(op==='fileKey')return fileKey(value)
     if(op==='optics')return appearance(value)
     if(op==='hotkey'){
       if(editing||inspecting||typeof value!=='string')throw Error('请先完成当前设置')
       return hotkey(value)
     }
     if(op==='previousVersions'){
     if(inspecting)throw Error('请等待当前升级操作完成')
     inspecting=true
     try{
       const list=await require('./previous.cjs')(app.getPath('userData'))
       const summaries=await require('./upgrade.cjs').summaries(list)
       return {versions:list.map(v=>v.name),summaries}
     }finally{inspecting=false}
   }
     if(['undoGroups','inspectUpgrade','importGroups','importApps','importFavorites','importWeb','importShelf'].includes(op)){
       if(inspecting)throw Error('请等待当前升级操作完成')
       const pending=upgrade,ownerPanel=panel,current=app.getPath('userData')
       upgrade=null
       inspecting=true
       try{
         const inspect=require('./upgrade.cjs')
         if(op==='undoGroups'){
           const receipt=lastGroups
           if(!receipt||receipt.panel!==ownerPanel||receipt.current!==current)throw Error('没有可撤销的分组导入')
           const groups=receipt.undo.inserted
           const choice=await dialog.showMessageBox(ownerPanel,{type:'question',title:'撤销分组导入',
             message:'备份后移除刚导入的 '+groups.length+' 个分组？',
             detail:groups.slice(0,20).map(g=>g.name).join('、')+(groups.length>20?'…':'')+'\n仅移除这些分组及其成员关系，保留应用。应用库已变化时停止撤销。',
             buttons:['取消','撤销分组导入'],defaultId:0,cancelId:0})
           if(choice.response!==1||panel!==ownerPanel)return {canceled:true}
           const result=await inspect.undoGroups(current,receipt.undo)
           lastGroups=null
           if(!owner.isDestroyed())request('go','reload').catch(()=>{})
           return result
         }
         lastGroups=null
         if(op==='inspectUpgrade'){
           let source
           if(value==='repeat')source=lastSource
           else if(value){
             const versions=await require('./previous.cjs')(current)
             source=versions.find(v=>v.name===value)?.source
           }else{
             lastSource=null
             const choice=await dialog.showOpenDialog(panel,{title:'选择已退出的旧版 PaneData',properties:['openDirectory','dontAddToRecent']})
             if(choice.canceled||!choice.filePaths.length||panel!==ownerPanel)return {canceled:true}
             source=choice.filePaths[0]
           }
           if(!source||panel!==ownerPanel)throw Error('请重新选择旧版目录')
           const result=await inspect(source,current)
           if(panel!==ownerPanel)return {canceled:true}
           lastSource=source
           result.sourceLabel=path.basename(path.dirname(source))+' / '+path.basename(source)
           if((result.web?.entries.length||result.refs?.entries.length||result.plan?.count||result.appPlan?.entries.length||result.favorites?.entries.length)&&panel===ownerPanel)
             upgrade={source,current,ownerPanel,web:result.web?.entries||[],revision:result.revision,plan:result.plan,groupSizes:result.groupSizes,entries:result.appPlan?.entries||[],favorites:result.favorites?.entries||[],refs:result.refs}
           return result
         }
         if(op==='importShelf'){
           if(!pending?.refs||pending.ownerPanel!==panel||pending.current!==current||
              !value||value.revision!==pending.refs.revision)throw Error('请重新预览暂存库')
           const {ids,revision}=value
           if(!Array.isArray(ids)||!ids.length||ids.length>pending.refs.entries.length)throw Error('请选择引用')
           const wanted=new Set(ids),chosen=pending.refs.entries.filter(r=>wanted.has(r.id))
           if(chosen.length!==ids.length)throw Error('引用选择无效，请重新预览')
           const confirm=await dialog.showMessageBox(panel,{type:'question',title:'确认导入暂存引用',
             message:'检查所选 '+chosen.length+' 条路径，备份后仅追加有效引用？',
             detail:['来源：'+pending.source,'不复制或移动文件。跳过失效或已变化的路径。',
               ...chosen.map(r=>(r.pin?'固定目录 · ':'暂存文件 · ')+r.path)].join('\n'),
             buttons:['取消','检查并导入引用'],defaultId:0,cancelId:0})
           if(confirm.response!==1||panel!==ownerPanel)return {canceled:true}
           const result=await inspect.importShelf(pending.source,current,revision,ids)
           if(result.backup&&!owner.isDestroyed())request('go','reload').catch(()=>{})
           return result
         }
         if(!pending||pending.ownerPanel!==panel||pending.current!==current||value?.revision!==pending.revision)throw Error('请重新预览旧版目录')
         const {source,plan,revision}=pending
         if(op==='importWeb'){
           const ids=value.ids
           if(!Array.isArray(ids)||!ids.length||ids.length>500)throw Error('请选择网页')
           const wanted=new Set(ids),chosen=pending.web.filter(r=>wanted.has(r.id))
           if(chosen.length!==ids.length)throw Error('网页选择失效，请重新预览')
           const answer=await dialog.showMessageBox(panel,{type:'question',title:'确认导入网页',message:'备份并追加 '+chosen.length+' 个网页收藏？',
             detail:['不会访问网页。请检查网址中的敏感参数。',source,...chosen.map(r=>r.url)].join('\n'),
             buttons:['取消','导入网页'],defaultId:0,cancelId:0})
           if(answer.response!==1||panel!==ownerPanel)return {canceled:true}
           const result=await inspect.importWeb(source,current,revision,ids)
           webChanged?.()
           return result
         }
         if(op==='importApps'||op==='importFavorites'){
           const stars=op==='importFavorites'
           const entries=stars?pending.favorites:pending.entries
           const ids=value.ids
           if(!Array.isArray(ids)||!ids.length||ids.length>entries.length)throw Error('请选择应用')
           const selected=new Set(ids),chosen=entries.filter(r=>selected.has(r.id))
           if(chosen.length!==ids.length)throw Error('应用选择无效，请重新预览')
           const confirm=await dialog.showMessageBox(panel,{type:'question',title:stars?'确认补齐收藏':'确认导入应用',
             message:stars?'备份后将所选 '+chosen.length+' 个应用移入星标区？':'检查所选 '+chosen.length+' 个入口，备份后仅新增有效记录？',
             detail:['来源：'+source,stars?'保留已有收藏和排序值。只添加星标，不修改应用目标。':'按下列顺序追加，不改变已有顺序或星标。不会启动应用，跳过失效路径。商店应用是否安装仍待核对。',
               ...chosen.map(r=>r.name+' · '+r.source+(r.exe&&r.exe!==r.source?' → '+r.exe:''))].join('\n'),
             buttons:['取消',stars?'仅补齐所选收藏':'检查并导入所选应用'],defaultId:0,cancelId:0})
           if(confirm.response!==1||panel!==ownerPanel)return {canceled:true}
           const result=stars?await inspect.importFavorites(source,current,revision,ids):
             await inspect.importApps(source,current,revision,chosen,shell)
           if(!owner.isDestroyed())request('go','reload').catch(()=>{})
           return result
         }
         if(!plan?.count)throw Error('没有可导入的分组')
         const names=value.names
         if(!Array.isArray(names)||!names.length||names.length>plan.count)throw Error('请选择分组')
         const wanted=new Set(names)
         let links=0
         const groups=plan.names.filter((name,i)=>{
           if(!wanted.has(name))return false
           links+=pending.groupSizes[i]
           return true
         })
         if(groups.length!==names.length)throw Error('请重新预览并选择分组')
         const choice=await dialog.showMessageBox(panel,{type:'question',title:'确认导入新分组',
           message:'备份本机应用库后，新增 '+groups.length+' 个分组和 '+links+' 条成员关系？',
           detail:'来源：'+source+'\n'+groups.slice(0,20).join('、')+(groups.length>20?' 等 '+groups.length+' 个分组':'')+'\n仅关联本机已有应用，跳过冲突分组。不导入应用、排序或暂存记录。',
           buttons:['取消','备份并导入新分组'],defaultId:0,cancelId:0})
         if(choice.response!==1||panel!==ownerPanel)return {canceled:true}
         const {undo,...result}=await inspect.importGroups(source,current,revision,groups)
         if(undo&&panel===ownerPanel){
           lastGroups={panel:ownerPanel,current,undo}
           result.canUndo=true
         }
         if(!owner.isDestroyed())request('go','reload').catch(()=>{})
         return result
       }finally{inspecting=false}
     }
     if(op==='quit'){app.quit();return {}}
     if(op==='go'){
       if(value==='checkUpdate'){await checkUpdate(panel);return {}}
       if(!['apps','files','desktop','folder','systemEntries','storeEntries','auditApps','newGroup','reload','pin','add','file','openInbox','sourceSettings','openQuota','openAgent','replayGuide','showDock','fold'].includes(value))throw Error('未知操作')
       showPane()
       const result=await request(op,value)
       if(!result?.error)panel?.hide()
       return result
     }
     if(!['read','save','export','preview','import','undo'].includes(op))throw Error('未支持的操作')
     if(op==='save'&&(![32,40,48].includes(value?.edge?.size)||typeof value.edge.snap!=='boolean'||typeof value.edge.auto!=='boolean'))throw Error('悬浮参数无效')
     const result=await request(op,value)
     if(result?.error||op==='preview'||op==='export')return result
     if(op==='save')configure(value.edge)
     return {...result,shake:shake(),sendTo:sendTo(),fileKey:fileKey(),optics:appearance(),edge:placement(),previousEdge:previousEdge(),binding:hotkey(),release:require('./services.cjs').label}
   }catch(err){return {error:err.message}}
 })
 async function preferences(value){
   if(value&&editing)throw Object.assign(Error('设置终端有未保存的更改'),{code:'CONTROL_DRAFT'})
   const result=await request(value?'save':'read',value)
   if(result?.error)throw Object.assign(Error(result.error),{code:result.code})
   if(value){
     configure(value.edge)
     if(panel&&!panel.isDestroyed())panel.webContents.send('preferences-changed')
   }
   const {size,auto,snap}=placement()
   const {mode,delay,dock}=result
   return {mode,delay,edge:{size,auto,snap},dock:{...dock,blur:dock.blur??52}}
 }
 return {open,getWindow:()=>panel,preferences}
}