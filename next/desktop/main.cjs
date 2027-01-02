const {app,BrowserWindow,ipcMain,dialog,screen,Tray,Menu,nativeImage,globalShortcut,shell}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const temporary=require('./temp.cjs')
const selfTest=process.argv.includes('--pane-self-test')
if(selfTest&&temporary.supervise(__filename,true)){
 app.exit(process.exitCode||0)
 return
}
const position=require('./position.cjs')
const bridge=require('./bridge.cjs')
const launcher=require("./launcher.cjs")
const agentSession=require('./relay.cjs').relay()
let clipHistory,services,controls,inbox,inboxTimer,quota,apps,win,tray,core,folded=false,shortcut=false,quitting=false,picking=false,pins=[]
let optics
function appearance(value){
 if(value!==undefined||!optics){
   optics=apps.appearance(value)
   require('electron').nativeTheme.themeSource=optics.theme
   if(win)both('pane-optics',optics)
 }
 return optics
}
let noticeUntil=0
let barWin,barReady,barShape,transparent=false,studio=false,watch=null,asleep=false
const sidebar=require('./sidebar.cjs')
const windows=require('./floats.cjs')
let floats
let placement,dragWindow,sideWatch,sideDisplay,dockDisplay=null
function showSidebar(display){
 const d=display||sidebar.monitor(placement,screen.getAllDisplays(),screen.getPrimaryDisplay())
 sideDisplay=d.id
 win.setBounds(sidebar.bounds(d.workArea,folded,placement))
 const {width,height}=win.getBounds()
 win.setShape(folded?[sidebar.strip(width,height,placement.side)]:[])
}
function watchSidebar(){
 clearInterval(sideWatch)
 if(!placement.auto||placement.side==='free')return
 const ready=sidebar.watch(folded)
 sideWatch=setInterval(()=>{
   if(!win||win.isDestroyed()||quitting){clearInterval(sideWatch);return}
   const p=screen.getCursorScreenPoint(),b=win.getBounds()
   const inside=sidebar.inside(p,b,folded,placement)
   if(folded&&position.blocked(sideDisplay))return
   if(!ready(Date.now(),inside,dragWindow||picking||core.busy()||!win.isVisible()))return
   win.webContents.send('auto-fold',!folded)
 },100)
}
function sidebarAction(e,action,options){
 if(e.senderFrame!==win.webContents.mainFrame||picking||quitting)return
 const p=screen.getCursorScreenPoint()
 const current=()=>screen.getAllDisplays().find(d=>d.id===sideDisplay)
 if(action==='start'){
   const b=win.getBounds()
   dragWindow={x:p.x-b.x,y:p.y-b.y}
   return
 }
 if(action==='cancel'){
   if(!dragWindow)return
   dragWindow=null
   showSidebar(current())
   return
 }
 let next,display
 if(action==='configure'&&options&&typeof options==='object'){
   display=current()
   next=sidebar.configure(placement,options)
 }else if(dragWindow&&(action==='move'||action==='end')){
   display=screen.getDisplayNearestPoint(p)
   next=sidebar.move(display,p,dragWindow,folded,placement)
   if(action==='move'){
     win.setBounds(sidebar.bounds(display.workArea,folded,next))
     return
   }
 }else return
 dragWindow=null
 try{
   apps.sidebar.save(next)
   placement=next
 }catch{
   win.webContents.send('sidebar-error')
 }
 showSidebar(display)
 watchSidebar()
 win.webContents.send('layout',folded,shortcut,false,placement)
}
function observeScreen(){
 const child=require('node:child_process').spawn(path.join(__dirname,'Focus.exe'),['--display-watch',String(process.pid)],{windowsHide:true,stdio:['pipe','pipe','ignore']})
 let enabled=!selfTest&&apps.hotkey.shake(),active=false
 child.stdin.on('error',()=>{active=false})
 function write(){if(child.stdin.writable)child.stdin.write(enabled?'shake-on\n':'shake-off\n')}
 if(enabled)write()
 const apply=line=>{
   if(line==='shake-on'||line==='shake-off'){active=line==='shake-on';return}
   if(line==='shake'){
     if(!active||!enabled||quitting||picking||dragWindow||core.busy()||!incomingReady||win.isDestroyed())return
     const display=screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
     if(!position.blocked(display.id))win.webContents.send('shake-files')
     return
   }
   if(quitting||!position.observe(line,screen)||!barWin?.isVisible())return
   positionDock(dockTarget(screen.getDisplayMatching(barWin.getBounds())),true)
 }
 require('node:readline').createInterface({input:child.stdout}).on('line',apply)
 child.on('error',()=>apply('0'))
 child.once('close',()=>{active=false;apply('0')})
 app.once('will-quit',()=>{if(child.exitCode===null)child.kill()})
 return value=>{
   if(value!==undefined){
     if(typeof value!=='boolean'||selfTest||(value&&!child.stdin.writable))throw Error('暂时无法启用摇动入口')
     enabled=apps.hotkey.shake(value)
     write()
   }
   return {enabled,available:!selfTest&&child.stdin.writable}
 }
}
function watchDock(enabled,delay=1050){
 clearInterval(watch)
 asleep=false
 if(!barWin?.isVisible()||studio||!enabled)return
 const display=screen.getDisplayMatching(barWin.getBounds())
 let outside=Date.now()
 watch=setInterval(()=>{
   if(!barWin||barWin.isDestroyed()){clearInterval(watch);return}
   const p=screen.getCursorScreenPoint(),r=barWin.getBounds()
   if(position.blocked(display.id))return
   const near=position.nearDock(p,r,display.bounds,asleep)
   if(near||picking)outside=Date.now()
   const hide=Date.now()>noticeUntil&&Date.now()-outside>delay
   if(hide)delay=1050
   if(asleep!==hide){
     asleep=hide
     if(hide){barShape=null;barWin.setShape([])}
     passThrough(hide||!barShape)
     barWin.webContents.send('sleep',hide)
   }
 },65)
}
function passThrough(value){
 if(transparent===value)return
 transparent=value
 barWin.setIgnoreMouseEvents(value)
}
function dockTarget(fallback){
 return dockDisplay===null?fallback:sidebar.monitor({display:dockDisplay},screen.getAllDisplays(),screen.getPrimaryDisplay())
}
function positionDock(display,geometryOnly=false){
 if(!barWin?.isVisible())return
 barShape=null
 passThrough(true)
 barWin.setOpacity?.(position.blocked(display.id)?0:1)
 barWin.setBounds(position(position.area(display),false,true))
 barWin.webContents.send('dock-reflow')
 if(!studio&&!geometryOnly)barWin.webContents.send('layout',false,shortcut,true,placement)
}
function displayChanged(){
 if(!win||win.isDestroyed())return
 layout(folded)
 if(barWin?.isVisible()){
   positionDock(dockTarget(screen.getDisplayMatching(barWin.getBounds())))
 }
}
function layout(value,display){
 if(!win||win.isDestroyed())return
 folded=!!value
 dragWindow=null
 showSidebar(display)
 watchSidebar()
 win.webContents.send('layout',folded,shortcut,false,placement)
 win.showInactive()
}
function fromBar(e){
 return !!barWin&&!barWin.isDestroyed()&&e.senderFrame===barWin.webContents.mainFrame
}
function both(channel,data,except){
 const send=w=>{if(w&&!w.isDestroyed()&&w.webContents!==except)w.webContents.send(channel,data)}
 send(win)
 send(barWin)
 for(const e of floats.entries()){
   if(channel==='inbox-changed'&&e.key!=='inbox')continue
   if(e.key==='inbox'&&channel!=='inbox-changed'&&channel!=='floats-changed'&&channel!=='pane-optics')continue
   send(e.window)
 }
}
function createSurface(img,bounds,alwaysOnTop=true){
 const surface=new BrowserWindow({...bounds,show:false,frame:false,transparent:true,
   hasShadow:false,resizable:false,alwaysOnTop,skipTaskbar:true,icon:img,
   webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
 surface.webContents.on('dom-ready',()=>surface.webContents.send('pane-optics',optics))
 surface.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 surface.webContents.on('will-navigate',e=>e.preventDefault())
 return surface
}
async function showBar(){
 if(barReady)return barReady
 const area=position.area(dockTarget(screen.getDisplayNearestPoint(screen.getCursorScreenPoint())))
 barWin=createSurface(icon(),position(area,false,true))
 barWin.on('close',e=>{
   if(!quitting){e.preventDefault();hideBar()}
 })
 barWin.on('closed',()=>{clearInterval(watch);barShape=null;barWin=null;barReady=null;transparent=false;studio=false})
 barReady=(async()=>{
   await barWin.loadFile(path.join(__dirname,'index.html'),{hash:'dock'})
   await barWin.webContents.executeJavaScript('firstLoad.then(()=>true)')
   if(quitting)return
   passThrough(true)
   barWin.setOpacity(position.blocked(screen.getDisplayMatching(barWin.getBounds()).id)?0:1)
   barWin.showInactive()
   barWin.webContents.send('layout',false,shortcut,true,placement)
   win.webContents.send('bar-visible',true)
 })()
 try{await barReady}catch(err){barWin?.destroy();throw err}
}
function hideBar(){
 if(!barWin||barWin.isDestroyed())return
 barWin.destroy()
 win.webContents.send('bar-visible',false)
}
function reveal(){
 layout(false,screen.getDisplayNearestPoint(screen.getCursorScreenPoint()))
 win.focus()
 win.webContents.send('focus-search')
}
function icon(){
 const data=Buffer.alloc(32*32*4)
 for(let y=2;y<30;y++)for(let x=2;x<30;x++){
  if(x===18||x===19)continue
  data.set(x<18?[229,96,38,255]:[255,171,106,255],4*(y*32+x))
 }
 return nativeImage.createFromBitmap(data,{width:32,height:32})
}
const mainVault=require('./vault.cjs')()
let indexing=false
let pendingScan,scanId=0,scanOwner
async function handle(event,msg,notify=()=>{},child){
 if(event.senderFrame!==win.webContents.mainFrame&&!fromBar(event)&&!child)throw Error('无效窗口')
 if(['indexProgress','pauseIndex','cancelNotes'].includes(msg.op)){
   if(msg.op==='indexProgress')return (child?child.vault:mainVault)?.progress()
   if(msg.op==='pauseIndex')return (child?child.vault:mainVault)?.pause(msg.paused)
   const vault=child?child.vault:mainVault
   vault?.cancel(true)
   return null
 }
 if(picking||core.busy())throw Error('请等待当前操作完成')
 const parent=child?.window||win
 const {op,target,ids,paths,mode,raw,token,choice}=msg
 let request,report
 async function importLinks(files,unreadable=0){
   const rows=await apps.inspect(files)
   const valid=[],skipped=[]
   for(const [i,row] of rows.entries()){
     if(row.error)skipped.push(row.name+' · '+row.error)
     else valid.push(i)
   }
   const result=valid.length?apps.commit(rows,valid,msg.groupId??0):{notice:'未导入应用',cancelled:true}
   if(unreadable)result.notice+=' · 不可读目录 '+unreadable+' 个'
   if(skipped.length)result.notice+=' · 跳过 '+skipped.length+' 项（'+skipped[0]+'）'
   return result
 }
 if(op==='catalog'){
   picking=true
   try{
     pendingScan=await apps.catalog(msg.kind)
     scanOwner=event.senderFrame
     return {scan:pendingScan,catalog:msg.kind,token:++scanId}
   }finally{picking=false}
 }else if(op==='renameEntry'){
   if(!Number.isSafeInteger(ids?.[0]))throw Error('无效入口')
   apps.rename(ids[0],msg.title)
   request={op:'list'}
 }else if(op==='auditApps'){
   picking=true
   try{
     const rows=await apps.audit()
     pendingScan={audit:rows}
     scanOwner=event.senderFrame
     return {audit:true,token:++scanId,scan:rows.map(({old,next,error})=>({
       name:old.name,source:old.source,previous:old.exe,exe:next?.exe,args:next?.args,cwd:next?.cwd,error,status:error?'需检查':'可修复'
     }))}
   }finally{picking=false}
 }else if(op==='commitScan'){
   if(!pendingScan||token!==scanId||scanOwner!==event.senderFrame)throw Error('预览已过期，请重新扫描')
   if(pendingScan.audit){
     report=apps.repairBatch(pendingScan.audit,ids)
     report.repaired=true
   }else report=apps.commit(pendingScan,ids,msg.groupId)
   pendingScan=null
   request={op:'list'}
 }else if(op==='cancelScan'){
   if(token===scanId&&scanOwner===event.senderFrame)pendingScan=null
   return null
 }else if(op==='buildIndex'||op==='clearIndex'){
   if(op==='clearIndex'&&child&&!child.vault)child.vault=require('./vault.cjs')()
   const vault=child?child.vault:mainVault
   if(!vault||indexing)throw Error('请先选库或等待其他索引操作完成')
   const store=require('./note-index.cjs').store(app.getPath('userData'),require('electron').safeStorage)
   indexing=true
   const sender=event.sender
   let invalid=false
   const stop=()=>{invalid=true;if(op==='buildIndex')vault.cancel(true)}
   const events=['destroyed','render-process-gone','did-start-navigation']
   for(const name of events)sender.once(name,stop)
   try{
     if(op==='clearIndex'){
       const expected=store.snapshot()
       const answer=await dialog.showMessageBox(parent,{type:'question',message:'删除此配置的本地笔记索引？',detail:'删除本地磁盘摘要，停止此配置各窗口正在进行的正文搜索并清空正文缓存。保留笔记、文件名列表和草稿。',buttons:['取消','清除索引'],defaultId:0,cancelId:0})
       if(answer.response!==1||invalid||parent.isDestroyed()||!event.senderFrame||event.senderFrame.detached)return {canceled:true}
       vault.clear(store,expected)
       for(const peer of [mainVault,...floats.entries().map(entry=>entry.vault)]){
         if(peer&&peer!==vault)peer.discard()
       }
       notify('peer-state',{indexCleared:true},sender)
       return {cleared:true}
     }
     return await vault.build(store,async root=>{
       const answer=await dialog.showMessageBox(parent,{type:'question',message:'刷新所选目录并读取 Markdown 正文更新索引？',
         detail:[root,'仅本机，最多 5000 篇、单篇 1 MiB、合计 256 MiB。字符摘要可能透露词语，使用系统加密保存在 PaneData（最多 24 MiB）。','仅保留一份，复用未变摘要，替换上次索引。重启后需重选目录并再次确认。包含新发现的笔记，完成后请重新选择追加目标。'].join('\n'),
         buttons:['取消','建立或复用索引'],defaultId:0,cancelId:0})
       return answer.response===1
     })
   }finally{
     indexing=false
     for(const name of events)sender.removeListener(name,stop)
   }
 }else if(op==='searchNotes'||op==='openNote'){
   const vault=child?child.vault:mainVault
   if(!vault)throw Error('请先选库')
   if(op==='searchNotes')return vault.search(msg.text)
   const {file}=await vault.checked(msg.noteId)
   if(!/obsidian/i.test(app.getApplicationNameForProtocol('obsidian://open')))throw Error('未识别 Obsidian 协议，请检查安装')
   await shell.openExternal('obsidian://open?path='+encodeURIComponent(file))
   return {opened:true}
 }else if(op==='pickVault'||op==='refreshVault'){
   picking=true
   try{
     const vault=child?(child.vault??=require('./vault.cjs')()):mainVault
     if(op==='refreshVault')return await vault.refresh()
     const picker=await dialog.showOpenDialog(parent,{title:'选择笔记目录 · 仅读取文件名',properties:['openDirectory','dontAddToRecent']})
     if(picker.canceled||!picker.filePaths.length)return {canceled:true}
     return await vault.scan(picker.filePaths[0])
   }finally{picking=false}
 }else if(op==='captureNote'){
   picking=true
   try{
     const vault=child?(child.vault??=require('./vault.cjs')()):mainVault
     const selected=msg.noteId!==undefined?await vault.checked(msg.noteId):null
     const picker=selected?{filePaths:[selected.file]}:await dialog.showOpenDialog(parent,{title:'选择要追加的 Obsidian 笔记',properties:['openFile','dontAddToRecent'],filters:[{name:'Markdown',extensions:['md']}]})
     if(picker.canceled||!picker.filePaths.length)return {canceled:true}
     return await require('./capture.cjs')(picker.filePaths[0],msg.text,async(file,text,backup,preview)=>{
       const answer=await dialog.showMessageBox(parent,{type:'question',message:'追加到这篇笔记末尾？',
         detail:preview,
         buttons:['取消','备份并追加'],defaultId:0,cancelId:0})
       if(answer.response===1&&msg.noteId!==undefined)await vault.checked(msg.noteId)
       return answer.response===1&&!parent.isDestroyed()&&!!event.senderFrame&&!event.senderFrame.detached
     },selected?.s)
   }finally{picking=false}
 }else if(op==='scene'){
   picking=true
   try{
     const notice=await require('./scene.cjs')(msg,{apps,pins,
         verify:dir=>core.request({op:'verify-pin',target:dir}),
       activate:r=>launcher.activate(r,opts=>dialog.showMessageBox(parent,opts),launcher.launch),
       open:async dir=>{
         if(await shell.openPath(dir))throw Error('目录不可用')
       }})
     report={notice,cancelled:true}
     request={op:'list'}
   }finally{picking=false}
 }else if(op==='saveGroup'||op==='dropGroup'){
   if(!Number.isSafeInteger(msg.groupId))throw Error('分组编号无效')
   const active=op==='saveGroup'?apps.saveGroup(msg.groupId,msg.title,ids):0
   if(op==='dropGroup')apps.dropGroup(msg.groupId)
   return {active,groups:apps.groups()}
 }else if(['desktop','folder','launchApp','newApp','appMenu','manageWindow','showApp','removeApp','favoriteApp','moveApp','quitPane'].includes(op)){
   if(op==='quitPane'){app.quit();return null}
   if(op==='desktop'||op==='folder'){
     picking=true
     try{
       let roots=[app.getPath('desktop')]
       if(process.env.PUBLIC)roots.push(path.join(process.env.PUBLIC,'Desktop'))
       let found=op==='desktop'?await launcher.scan(roots,false):null
       if(op==='folder'){
         const counts=new Map()
         for(const item of apps.list()){
           if(!item.exe)continue
           const dir=path.dirname(item.source)
           counts.set(dir,(counts.get(dir)||0)+1)
         }
         const preferred=[...counts].filter(([dir,n])=>n>1&&/^[a-z]:/i.test(dir)&&fs.existsSync(dir)).sort((a,b)=>b[1]-a[1])[0]
         const d=await dialog.showOpenDialog(parent,{properties:['openDirectory'],defaultPath:preferred?.[0]||roots[0],
           title:'直接导入本目录及子目录的快捷方式'})
         if(d.canceled)return null
         found=await launcher.scan(d.filePaths,true)
       }
       if(!found.files.length)throw Error(found.errors.length?'目录不可读或没有可导入的快捷方式':'未找到 .lnk 快捷方式，请选其他文件夹')
       report=await importLinks(found.files,found.errors.length)
       request={op:'list'}
     }finally{picking=false}
   }else{
     const id=ids?.[0]
     if(!Number.isSafeInteger(id))throw Error('无效应用')
     const r=apps.get(id)
     if(!r)throw Error('应用已移除')
     if(op==='appMenu'){
       picking=true
       try{
         if(!await require('./app-menu.cjs')(r,()=>apps.get(id)))return null
       }catch{
         await dialog.showMessageBox(parent,{type:'warning',message:'未能完成操作，请检查窗口是否变化或权限受限'})
         return null
       }finally{picking=false}
     }
     if(op==='manageWindow'){
       picking=true
       try{
         const ask=opts=>dialog.showMessageBox(parent,opts)
         const action=await require('./focus.cjs').manage(r,ask)
         if(action==='close')await ask({message:'关闭请求已发出',detail:'请在原应用中核对保存提示和关闭结果。'})
       }catch(e){
         await dialog.showMessageBox(parent,{type:'warning',message:'未操作窗口',detail:/^[一-鿿]/.test(e.message)?e.message:'无法读取窗口，请检查应用权限'})
       }finally{picking=false}
       return null
     }
     if(op==='moveApp'){apps.move(id,ids[1],msg.after===true);request={op:'list'}}
     else if(op==='favoriteApp'){apps.toggle(id);request={op:'list'}}
     else if(op==='removeApp'){apps.remove(id);request={op:'list'}}
     else if(op==='showApp'&&!r.exe)throw Error('此入口没有可定位的程序文件')
     else if(!r.exe&&!['shell','store'].includes(r.kind))throw Error('无效的应用记录')
     else if(r.exe&&!fs.statSync(r.exe,{throwIfNoEntry:false})?.isFile()){
       picking=true
       try{
         const fixed=await apps.repair(id,async(old,next)=>{
           const answer=await dialog.showMessageBox(parent,{
             type:'question',message:'找不到 '+old.name+'，是否更新启动位置？',
             detail:['原程序：'+old.exe,'快捷方式：'+old.source,'新程序：'+next.exe,'参数：'+(next.args||'无'),'工作目录：'+next.cwd,'只更新记录，再次点击才会启动。'].join('\n'),
             buttons:['取消','更新位置'],defaultId:0,cancelId:0})
           return answer.response===1
         })
         if(!fixed)return null
         request={op:'list'}
       }catch(e){
         await dialog.showMessageBox(parent,{type:'warning',message:'未更新 '+r.name,detail:e.message})
         return null
       }finally{picking=false}
     }
     else if(op==='showApp'){shell.showItemInFolder(r.exe);return null}
     else{
       try{
         if(r.review){
           picking=true
           try{
             const answer=await dialog.showMessageBox(parent,{type:'question',message:'首次核对导入的程序 · '+r.name,
               detail:[r.source,r.exe,'参数：'+r.args,'工作目录：'+r.cwd,'仅信任已确认来源的启动方式。以后单击直接启动。'].join('\n'),
               buttons:['取消','信任并启动'],defaultId:0,cancelId:0})
             if(answer.response!==1)return null
             apps.approveLaunch(r)
           }finally{picking=false}
         }
         if(r.kind==='shell'||r.kind==='store')await require('./windows.cjs').open(r)
         else if((op==='launchApp'||op==='appMenu')&&launcher.activate){
           picking=true
           try{if(await launcher.activate(r,opts=>dialog.showMessageBox(parent,opts),launcher.launch,undefined,op==='launchApp'?'toggle':'start')===false)return null}
           finally{picking=false}
         }else await launcher.launch(r)
         notify('recent-use',{type:'app',id:r.id,path:r.exe||r.source})
       }
       catch(e){
         picking=true
         try{await dialog.showMessageBox(parent,{type:'warning',message:'启动失败 · '+r.name,detail:e.message})}
         finally{picking=false}
       }
       return null
     }
   }
 }else if(op==='export'){
   picking=true
   try{
     const {parseConfig}=await import('./config.mjs')
     const body=JSON.stringify(parseConfig(raw))
     const result=await dialog.showSaveDialog(controls?.getWindow()?.isVisible()?controls.getWindow():win,{defaultPath:'Pane-Settings-'+Date.now()+'.json',filters:[{name:'JSON',extensions:['json']}]})
     if(result.canceled)return false
     if(!/\.json$/i.test(result.filePath))throw Error('请使用 .json 文件名')
     await fs.promises.writeFile(result.filePath,body,{flag:'wx',mode:0o600})
     return true
   }finally{picking=false}
 }else if(op==='receiveReferences'){
   if(child||!sendTo?.pending())return null
   const files=sendTo.take()
   if(!files.length)throw Error('未收到可暂存的本地文件')
   request={op:'drop',paths:files}
 }else if(op==='pin'||op==='pick'){
   picking=true
   try{
     let result
     if(op==='pick' && process.platform==='win32'){
       const execFile=require('node:util').promisify(require('node:child_process').execFile)
       const owner=parent.getNativeWindowHandle().readUInt32LE(0).toString()
       const {stdout}=await execFile(path.join(__dirname,'Picker.exe'),msg.appsOnly===true?[owner,'apps']:[owner],{windowsHide:true,encoding:'utf8'})
       if(!stdout)return null
       result={filePaths:stdout.split('\n')}
     }else result=await dialog.showOpenDialog(parent,{properties:op==='pin'?['openDirectory']:['openFile','multiSelections']})
     if(result.canceled)return null
     if(op==='pick'&&msg.appsOnly===true&&result.filePaths.some(f=>!/[.](exe|lnk)$/i.test(f)))throw Error('请选择 EXE 程序或 LNK 快捷方式')
     request={op:op==='pin'?'pin':'drop',paths:result.filePaths}
   }finally{picking=false}
 }else if(op==='verifyPair'){
   const id=require('node:crypto').randomUUID(),frame=event.senderFrame
   if(!frame||frame.detached)throw Error('窗口已关闭')
   frame.send('copy-progress',{id,proof:true})
   try{
     const {hash,bytes,source,copy,reviewed}=await core.request({op,ids,token},{id,frame})
     if(reviewed)notify('peer-state',{verifiedPair:{id:ids[0],batch:token}})
     return {hash,bytes,source,copy,reviewed}
   }finally{if(!frame.detached)frame.send('copy-progress',{id,proof:true,finished:true})}
 }else if(op==='locateCopy'){
   if(!Array.isArray(ids)||ids.length!==1||!Number.isSafeInteger(ids[0]))throw Error('请选择一个已完成项')
   const copy=await core.request({op,ids})
   shell.showItemInFolder(copy)
   return null
 }else if(op==='moveFile'||op==='undoFile'){
   if(!Array.isArray(ids)||ids.length!==1||!Number.isSafeInteger(ids[0]))throw Error('请单选一个普通文件')
   const undo=op==='undoFile'
   picking=true
   try{
     const expected=await core.request({op:'previewMove',ids,target,undo})
     const result=await dialog.showMessageBox(parent,expected.keepBoth?{
       type:'question',title:'跨盘复制并保留原件',
       message:'跨盘暂不移动原件。是否只复制并校验？',
       detail:['从　'+expected.plan.from,'到　'+expected.plan.to,'遇到同名停止，不覆盖。成功后保留两份，可在「定位」中核对 SHA-256。不会自动删除或回收原件。'].join('\n'),
       buttons:['取消','只复制，保留原件'],defaultId:0,cancelId:0
     }:{
       type:'warning',title:undo?'撤销移动':'移动原件',
       message:undo?'将文件移回原目录？':'确认移动这个文件？原路径将不再保留文件。',
       detail:'从　'+expected.from+'\n到　'+expected.to+'\n同名不会覆盖。文件被修改、移走或移除暂存记录后无法直接撤销。',
       buttons:['取消',undo?'移回原处':'移动原件'],defaultId:0,cancelId:0})
     if(result.response!==1||parent.isDestroyed()||!event.senderFrame||event.senderFrame.detached)return null
     request={op:expected.keepBoth?'preparePair':'relocate',expected}
   }finally{picking=false}
 }else if(op==='review'){
   if(!Array.isArray(ids)||ids.length!==1||!Number.isSafeInteger(ids[0]))throw Error('请选择一个中断项')
   picking=true
   try{
     const expected=await core.request({op:'interrupted',ids})
     const ready=expected.action==='ready',done=expected.action==='done'
     const buttons=['取消','仅移除记录']
     if(ready||done)buttons.push(done?'确认已完成':'恢复待投递')
     const result=await dialog.showMessageBox(parent,{
       type:'question',title:'核对中断的投递',
       message:done?'已核对副本身份和内容，可确认完成':ready?'没有发现已交付的副本，可恢复待投递':'无法确认原件、目的地或副本，请手动核对',
       detail:'原件　'+expected.path+'\n目标　'+(expected.output||expected.dir||'未记录')+
         (expected.part?'\n待核对的临时路径　'+expected.part+'\n未确认归属，请勿直接删除。':'\n目的地可能留有中断时的 .part 文件。')+
         '\n只更新暂存记录，不自动复制或删除文件。',
       buttons,defaultId:0,cancelId:0})
     if(parent.isDestroyed()||event.senderFrame?.detached||![1,2].includes(result.response))return null
     request=result.response===2?{op:'recover',expected}:{op:'review',ids,expected}
   }finally{picking=false}
 }else if(op==='renew'){
   if(!Array.isArray(ids)||ids.length!==1||!Number.isSafeInteger(ids[0]))throw Error('请选择一个文件')
   picking=true
   try{
     const expected=await core.request({op:'changed',ids})
     const result=await dialog.showMessageBox(parent,{
       type:'question',title:'更新暂存引用',message:'改用此路径下的当前文件？',
       detail:expected.path+'\n原记录 '+expected.oldBytes+' 字节，当前 '+expected.bytes+' 字节。\n只更新暂存引用，不打开或复制文件。确认后需要重新勾选。',
       buttons:['取消','更新引用'],defaultId:0,cancelId:0})
     if(result.response!==1||parent.isDestroyed()||event.senderFrame?.detached)return null
     request={op,expected}
   }finally{picking=false}
 }else if(op==='openItem'||op==='locate'){
   picking=true
   try{
     const opened=await require('./access.cjs')({id:ids?.[0],locate:op==='locate',core,shell,
       confirm:async detail=>(await dialog.showMessageBox(parent,{type:'question',message:'确认打开此项？',detail,buttons:['取消','打开'],defaultId:0,cancelId:0})).response===1})
     if(opened)notify('recent-use',{type:'file',id:ids[0],path:opened})
     return null
   }finally{picking=false}
 }else if(op==='open'){
   if(!pins.includes(target))throw Error('目录不可用，请刷新并重新固定')
   await core.request({op:'verify-pin',target})
   const err=await shell.openPath(target)
   if(err)throw Error(err)
   notify('recent-use',{type:'dir',path:target})
   return null
 }else if(['list','remove','send','unpin','drop','resolve','apply','restore','preview'].includes(op)){
   request={op,ids,target,paths,mode,raw,currentDock:msg.currentDock,token,choice,interactive:true}
 }else throw Error('无效操作')
 if(request.op==='drop'&&op!=='receiveReferences'&&!(op==='pick'&&msg.references===true)&&child?.key!=='files'&&!request.target&&Array.isArray(request.paths)){
   const links=request.paths.filter(f=>typeof f==='string'&&(/\.lnk$/i.test(f)||(msg.appDrop===true&&/\.exe$/i.test(f)))&&path.isAbsolute(f))
   if(links.length){
     picking=true
     try{
       report=await importLinks(links)
       request.paths=request.paths.filter(f=>!links.includes(f))
     }finally{picking=false}
   }
 }
 const copying=request.op==='preparePair'||request.op==='send'||request.op==='resolve'||(request.op==='drop'&&request.target)
 let state
 if(copying){
   const id=require('node:crypto').randomUUID(),frame=event.senderFrame
   const progress=data=>{if(frame&&!frame.detached)frame.send('copy-progress',{id,...data})}
   try{state=await core.request(request,{id,frame,progress})}
   finally{progress({finished:true})}
 }else state=await core.request(request)
 if(op==='receiveReferences')state.notice='已接收 '+state.added.length+' 个文件引用，原件保留'
 state.apps=apps.list()
 state.groups=apps.groups()
 state.templates=apps.guide?.templates
 if(report){state.notice=report.notice;state.imported=!report.repaired&&!report.cancelled;state.group=report.group||0}
 if(state.pins)pins=state.pins.filter(p=>!state.disabled.includes(p))
 return state
}
const installed=app.isPackaged&&fs.existsSync(path.join(process.resourcesPath,'installed.flag'))
if(installed||app.isPackaged&&fs.existsSync(path.join(process.resourcesPath,'portable.flag'))||selfTest){
 const data=process.argv.includes('--pane-self-test')?path.join(require('node:os').tmpdir(),'profile'):
   installed?path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'Pane','Profiles',app.getVersion(),'PaneData'):path.join(path.dirname(process.execPath),'PaneData')
 try{
   fs.mkdirSync(data,{recursive:true})
   fs.accessSync(data,fs.constants.W_OK)
   app.setPath('userData',data)
   app.setPath('sessionData',data)
 }catch{
   dialog.showErrorBox('Pane','请完整解压到可写目录后启动')
   app.exit(1)
 }
}
const explorer=require('./sendto.cjs')
const incoming=selfTest?[]:explorer.parse(process.argv)
const sendFolder=path.join(process.env.APPDATA||app.getPath('appData'),'Microsoft','Windows','SendTo')
const sendTo=process.platform==='win32'&&!selfTest&&app.isPackaged?explorer.integration(shell,process.execPath,sendFolder):null
let incomingReady=false
function deliverIncoming(){
 if(!incomingReady||quitting||!sendTo?.pending()||win.isDestroyed())return
 reveal()
 win.webContents.send('receive-references')
}
if(!app.requestSingleInstanceLock({incoming}))app.quit()
else{
 if(!selfTest){
   const housekeeping=temporary.maintenance()
   app.once('will-quit',()=>housekeeping.finish())
 }
 sendTo?.enqueue(incoming)
 app.on('second-instance',(_event,_argv,_cwd,data)=>{
   if(sendTo?.enqueue(data?.incoming))deliverIncoming()
   else if(win)reveal()
 })
 app.whenReady().then(async()=>{
   apps=launcher.library(app.getPath("userData"),shell)
   appearance()
   let welcome=apps.guide.welcome&&!process.argv.includes('--pane-self-test')
   placement=apps.sidebar.load()
   dockDisplay=apps.sidebar.loadDock()
   core=bridge(path.join(app.getPath('userData'),'p2-shelf'))
   const img=icon()
   win=createSurface(img,position(screen.getPrimaryDisplay().workArea,false))
   win.on('close',e=>{if(!quitting){e.preventDefault();layout(true)}})
   const {DatabaseSync}=require('node:sqlite')
   floats=windows.create({
     screen,owner:win,groups:apps.groups,
     store:windows.storage(new DatabaseSync(path.join(app.getPath('userData'),'applications.db'))),
     make:bounds=>createSurface(img,bounds,false),
     load:async(surface,key)=>{
       await surface.loadFile(path.join(__dirname,'index.html'),{hash:'float='+key})
       await surface.webContents.executeJavaScript('firstLoad.then(()=>true)')
       surface.webContents.send('layout',false,shortcut,false,{side:'free',auto:false,snap:false,size:placement.size})
     },
     notify:keys=>both('floats-changed',keys),
     canClose:surface=>!picking&&!core.busy()&&surface.webContents.executeJavaScript(
       "!busy&&!document.querySelector('dialog[open]:not(#inbox)')"),
     onError:message=>dialog.showMessageBox(win,{type:'warning',message})
   })
   ipcMain.handle('float',(e,action,key,atCursor)=>{
     const child=floats.source(e)
     if(quitting||(!child&&!fromBar(e)&&e.senderFrame!==win.webContents.mainFrame))throw Error('无效窗口')
     if(action!=='list'&&(welcome||picking||core.busy()))throw Error('请先完成当前操作')
     return floats.action(action,key,atCursor,child)
   })
   function webChanged(rows=apps.web.list()){
         for(const w of [win,barWin,...floats.entries().filter(c=>c.key==='files').map(c=>c.window)]){
           if(w&&!w.isDestroyed())w.webContents.send('web-changed',rows)
         }
   }
   ipcMain.handle('web-bookmarks',async(e,op,value)=>{
     const child=floats.source(e),bar=fromBar(e)
     if(quitting||picking||(!bar&&child?.key!=='files'&&e.senderFrame!==win.webContents.mainFrame)||
       (bar&&!['list','open'].includes(op)))return {error:'不可用'}
     const parent=bar?barWin:child?.window||win
     const confirm=async(message,detail,label)=>{
       picking=true
       try{
         const answer=await dialog.showMessageBox(parent,{type:'question',message,detail,buttons:['取消',label],defaultId:0,cancelId:0})
         return answer.response===1&&!parent.isDestroyed()&&!quitting
       }finally{picking=false}
     }
     try{
       if(op==='add')apps.web.add(value)
       else if(op==='remove'){
         const row=apps.web.get(value)
         if(!await confirm('移除这个网页收藏？',row.url,'移除'))return {canceled:true}
         apps.web.remove(row)
       }else if(op==='open'){
         const opened=await apps.web.open(value,url=>confirm('使用默认浏览器打开？',url,'打开'),url=>shell.openExternal(url))
         if(!opened)return {canceled:true}
       }else if(op!=='list')throw Error('无效操作')
       const rows=apps.web.list()
       if(op==='add'||op==='remove'){
         webChanged(rows)
       }
       return {rows}
     }catch(err){return {error:/^[一-鿿]/.test(err.message)?err.message:'操作失败，请检查本机收藏或默认浏览器'}}
   })
   ipcMain.handle('note-clipboard',e=>{
     const child=floats.source(e)
     if(quitting||picking||!e.sender.isFocused()||
        (e.senderFrame!==win.webContents.mainFrame&&child?.key!=='files'))throw Error('请先打开文件页的记笔记窗口')
     const text=process.argv.includes('--pane-self-test')?'https://example.test/fixture?q=private#part':require('electron').clipboard.readText()
     if(text.length>4000)return {error:'剪贴板超过 4000 字，请手动选取需要的部分'}
     return {text}
   })
   ipcMain.on('stop-copy',(e,id)=>{if(e.senderFrame)core.cancel(e.senderFrame,id)})
   let lastState,promptOwner
   ipcMain.handle('pane',async(e,msg)=>{
     const bar=fromBar(e),child=floats.source(e)
     if(quitting||(!child&&!bar&&e.senderFrame!==win.webContents.mainFrame))throw Error('无效窗口')
     if(bar&&!['list','launchApp','newApp','appMenu','manageWindow','showApp','favoriteApp','moveApp','removeApp','pick','drop','resolve','open','openItem','showItem'].includes(msg.op))throw Error('请在 Pane 中操作')
     if(child)msg=windows.request(child.key,msg)
     // The file worker only keeps one pending conflict. Hydrate new windows from the
     // last published snapshot so a second renderer cannot cancel another's prompt.
     if(promptOwner?.sender.isDestroyed()||promptOwner?.frame.detached)promptOwner=null
     if(msg.op==='list'&&(child?.loading||child?.key==='inbox'||promptOwner)&&lastState){
       const empty={rows:[],pins:[],disabled:[],apps:[],groups:[],added:[],errors:[],results:[]}
       if(child?.key==='inbox')return {...empty,cfg:lastState.cfg}
       return {...empty,...lastState,apps:apps.list(),groups:apps.groups(),templates:apps.guide.templates}
     }
     if(promptOwner&&!['indexProgress','pauseIndex','cancelNotes'].includes(msg.op)&&(msg.op!=='resolve'||e.senderFrame!==promptOwner.frame||msg.token!==promptOwner.token))
       throw Error('请先处理另一窗口中的文件重名提示')
     if(msg.op==='dropGroup')await floats.checkGroup(msg.groupId)
     let result
     try{result=await handle(e,msg,both,child)}
     finally{if(msg.op==='resolve')promptOwner=null}
     if(msg.op==='verifyPair'&&result?.reviewed&&lastState){
       const item=lastState.rows.find(r=>r.id===msg.ids[0]&&r.batch===msg.token)
       if(item)delete item.keepBoth
     }
     if(result?.prompt)promptOwner={sender:e.sender,frame:e.senderFrame,token:result.prompt.token}
     // Only application state carries groups. Vault results also use rows but belong to one frame.
     if(Array.isArray(result?.groups)){
       floats.prune(result.groups)
       const shelf=Array.isArray(result.rows)&&Array.isArray(result.pins)&&Array.isArray(result.disabled)
       const update=shelf?
         {rows:result.rows,pins:result.pins,disabled:result.disabled,apps:result.apps,groups:result.groups,cfg:result.cfg,hasBackup:result.hasBackup}:
         {groups:result.groups}
       if(shelf)lastState=update
       both('peer-state',update,e.sender)
     }
     return result
   })
   const shake=observeScreen()
   const keys=require('./hotkey.cjs').bind(globalShortcut,apps.hotkey,reveal,process.argv.includes('--pane-self-test'))
   const fileKey=require('./hotkey.cjs').bindPicker(globalShortcut,apps.hotkey,()=>{
     if(quitting||picking||core.busy()||!win||win.isDestroyed()||win.webContents.isLoading())return
     reveal()
     win.webContents.send('pick-references')
   },process.argv.includes('--pane-self-test'))
   shortcut=keys.read().active
   controls=require('./controller.cjs')(win,img,reveal,()=>placement,options=>{
     const next=sidebar.configure(placement,options)
     if(next.size===placement.size&&next.auto===placement.auto&&next.snap===placement.snap)return
     apps.sidebar.save(next)
     placement=next
     showSidebar();watchSidebar();win.webContents.send('layout',folded,shortcut,false,placement)
   },webChanged,checkUpdate,()=>apps.sidebar.previous(),choice=>{
     if(choice===undefined)return keys.read()
     const result=keys.apply(choice)
     shortcut=result.active
     win.webContents.send('layout',folded,shortcut,false,placement)
     return result
   },appearance,fileKey,sendTo?.toggle,shake)
   const inboxHome=process.argv.includes('--pane-self-test')?app.getPath('userData'):path.join(process.env.LOCALAPPDATA||app.getPath('userData'),'PaneNext','Inbox')
   if(!selfTest)clipHistory=require('./history.cjs').create({
     base:process.env.LOCALAPPDATA||app.getPath('userData'),profile:app.getPath('userData'),
     storage:require('electron').safeStorage,copy:(text,kind)=>{
       const {clipboard}=require('electron')
       if(kind!=='image')return clipboard.writeText(text)
       const image=nativeImage.createFromBuffer(Buffer.from(text,'base64'))
       if(image.isEmpty())throw Error('image')
       clipboard.writeImage(image)
     },
     notify:()=>{if(!quitting&&!win.isDestroyed())win.webContents.send('history-changed')}
   })
   ipcMain.handle('clip-history',(event,op,id)=>{
     if(!clipHistory||quitting||event.senderFrame!==win.webContents.mainFrame)throw Error('仅主窗可用')
     try{return clipHistory.run(op,id)}catch{throw Error('无法操作本地记录')}
   })
   const messaging=require('./inbox.cjs')
   inbox=messaging.create({dir:inboxHome,safeStorage:messaging.windowsStorage(),legacy:require('electron').safeStorage,onChange:s=>{
     if(!win.isDestroyed()&&!quitting)both('inbox-changed',s)
   }})
   ipcMain.handle('inbox',async(e,op,value)=>{
     const child=floats.source(e)
     if(quitting||(!child&&e.senderFrame!==win.webContents.mainFrame&&!fromBar(e)))throw Error('无效窗口')
     if(child&&child.key!=='inbox'){
       if(op==='list')return {items:[],accounts:[],windows:{}}
       throw Error('请在消息窗中操作')
     }
     if(child&&!['list','read','refresh','open'].includes(op))return {failure:'请在 Pane 主窗中管理消息来源'}
     if(op==='notificationSettings'){
       try{await shell.openExternal('ms-settings:notifications');return await inbox.action('list')}
       catch{return {failure:'无法打开系统设置，请手动进入 Windows 设置 → 系统 → 通知'}}
     }
     try{return await inbox.action(op,value)}
     catch(err){return {failure:/^[一-鿿]/.test(err.message)?err.message:'操作失败，请检查本机存储权限'}}
   })
   inboxTimer=setInterval(()=>inbox.refresh(),30000)
   inbox.refresh()
   services=require('./services.cjs').create({
     home:app.getPath('userData'),apps,preferences:controls.preferences,
     mode:()=>folded?(barWin?'Dock':'folded'):'Pane',
     shelf:async()=> (await core.request({op:'ai-shelf'})).rows,
     unread:async()=> (await inbox.action('list')).items,
     launch:r=>['shell','store'].includes(r.kind)?require('./windows.cjs').open(r):launcher.launch(r)
   })
   await services.resume()
   ipcMain.handle('service-access',async(e,op,value)=>{
     const panel=controls?.getWindow()
     if(!panel||panel.isDestroyed()||e.senderFrame!==panel.webContents.mainFrame||quitting)throw Error('无效窗口')
     try{return await services.admin(op,value)}catch(e){return {error:e.message}}
   })
   ipcMain.handle('agent',(e,action,value,token)=>{
     if(e.senderFrame!==win.webContents.mainFrame||quitting||!Number.isSafeInteger(token))throw Error('无效窗口')
     if(folded&&action!=='disconnect')return {status:'请打开侧栏'}
     return agentSession(action,value,item=>{
       if(!win.isDestroyed()&&e.senderFrame===win.webContents.mainFrame)e.sender.send('agent-item',token,item)
     })
   })
   for(const event of ['render-process-gone','did-start-loading','destroyed']){
     win.webContents.on(event,()=>agentSession('disconnect'))
   }
   const cli=require('./quota.cjs')
   quota=cli.session(async signal=>{
     if(picking)return null
     picking=true
     try{
       const auto=await cli.discover(signal)
       if(auto||signal.aborted)return auto
       const selected=await dialog.showOpenDialog(win,{
         title:'未发现可信 CLI，请选择有 OpenAI 签名的 codex.exe',
         filters:[{name:'Codex CLI',extensions:['exe']}],properties:['openFile']})
       if(selected.canceled||signal.aborted)return null
       return await cli.verify(selected.filePaths[0],signal)||'invalid'
     }finally{picking=false}
   },{read:async(file,signal)=>await cli.verify(file,signal)===file?require('./codex.cjs').read(file,signal):{status:'missing'}})
   ipcMain.handle('quota',(e,action)=>{
     if(e.senderFrame!==win.webContents.mainFrame||quitting)throw Error('无效窗口')
     if(folded&&action!=='disconnect')return {status:'offline',connected:false}
     return quota(action)
   })
   win.webContents.on('render-process-gone',()=>quota('disconnect'))
   win.webContents.on('did-start-loading',()=>quota('disconnect'))
   win.on('closed',()=>quota('disconnect'))
   ipcMain.handle('changeIcon',async(event,id)=>{
     const child=floats.source(event),parent=child?.window||win
     if(quitting||(!child?.key.startsWith('apps')&&event.senderFrame!==win.webContents.mainFrame&&!fromBar(event))||!Number.isSafeInteger(id)||picking||!apps.get(id))return false
     picking=true
     try{
       const icons=require('./icons.cjs')
       const item=apps.get(id)
       const choice=await dialog.showMessageBox(parent,!item.exe?{
         message:'设置图标 · '+item.name,buttons:['选择图片或程序','恢复系统图标','取消'],cancelId:2,defaultId:2
       }:{
         message:'设置图标 · '+item.name,
         detail:'当前：'+icons.iconMode(item.customIcon)+'\n如果快捷方式显示了通用图标，可以改用 EXE 图标。选择新来源会替换当前设置。',
         buttons:['选择图片或程序','优先使用 EXE 图标','恢复自动提取','取消'],cancelId:3,defaultId:3
       })
       if(!item.exe&&choice.response===2)return false
       if(![0,1,2].includes(choice.response))return false
       let src=item.exe&&choice.response===1?icons.EXE_ICON:null
       if(choice.response===0){
         const result=await dialog.showOpenDialog(parent,{title:'仅提取图标，不会启动程序',properties:['openFile'],filters:[{name:'图标、图片或程序',extensions:['png','ico','jpg','jpeg','exe']}]})
         if(result.canceled)return false
         src=await icons.read(result.filePaths[0],0,nativeImage)
         if(!src)throw Error('未读取到图标，原图标已保留')
       }
       apps.setIcon(id,src)
       both('peer-state',{apps:apps.list(),invalidateIcons:true})
       return true
     }finally{picking=false}
   })
   ipcMain.handle('appIcon',async(event,id)=>{
     if(quitting||(event.senderFrame!==win.webContents.mainFrame&&!fromBar(event)&&!floats.source(event)?.key.startsWith('apps'))||!Number.isSafeInteger(id))return null
     const r=apps.get(id)
     if(!r)return null
     return require('./icons.cjs').resolve(r,{app,shell,nativeImage})
   })
   ipcMain.handle('finish-guide',(e,status,names)=>{
     if(e.senderFrame!==win.webContents.mainFrame)throw Error('无效窗口')
     welcome=false
     const added=apps.guide.finish(status,names)
     both('peer-state',{groups:apps.groups()},e.sender)
     return {added,groups:apps.groups()}
   })
   // controller.cjs handles the main window's Ctrl+K. Dock shares that same controller.
   ipcMain.on('control-open',e=>{if(fromBar(e))controls.open()})
   ipcMain.on('dock',async(e,value,route)=>{
     if(welcome||quitting||picking)return
     if(fromBar(e)){
       layout(false)
       win.webContents.send('pane-route',route)
       if(!route?.drag)win.focus()
     }else if(floats.source(e)?.key==='inbox'&&route?.inbox===true){
       layout(false)
       win.webContents.send('pane-route',{inbox:true})
       win.focus()
     }else if(e.senderFrame===win.webContents.mainFrame){
       if(value===true){
         try{await showBar()}catch{win.webContents.send('bar-visible',false)}
       }else hideBar()
     }
   })
   ipcMain.on('appearance',(e,open,auto,delay)=>{
     if(!fromBar(e))return
     // Keep the compositor surface still. Only the clipped hit region changes for popups.
     studio=open==='inbox'?'inbox':open===true
     watchDock(auto===true,delay===2500?2500:1050)
   })
   // Use the native window region. Full-screen windows can suppress forwarded mousemove.
   ipcMain.on('dock-notice',(e,shelf)=>{
     if(quitting||!fromBar(e)||position.blocked(screen.getDisplayMatching(barWin.getBounds()).id))return
     noticeUntil=Date.now()+(shelf===true?4400:2400)
     if(asleep){
       asleep=false
       barWin.webContents.send('sleep',false)
     }
   })
   ipcMain.on('dock-region',(e,geometry)=>{
     if(asleep||quitting||!fromBar(e)||position.blocked(screen.getDisplayMatching(barWin.getBounds()).id))return
     const rows=position.dockRegion(barWin.getBounds(),geometry)
     if(!rows)return
     const next=JSON.stringify(rows)
     if(next!==barShape){barWin.setShape(rows);barShape=next}
     passThrough(false)
   })
   ipcMain.on('sidebar',(e,action,options)=>{
     const child=floats.source(e)
     if(!child)return sidebarAction(e,action,options)
     if(!quitting&&!picking)floats.move(child,action)
   })
   ipcMain.on('fold',(e,value,automatic)=>{
     if(e.senderFrame!==win.webContents.mainFrame||picking)return
     if(automatic==='shake'){
       const display=screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
       if(!value&&!position.blocked(display.id)&&!dragWindow&&!core.busy())layout(false,display)
       return
     }
     if(automatic&&!value&&position.blocked(sideDisplay))return
     if(automatic&&automatic!=='hover'){
       if(dragWindow||value===folded||!placement.auto||placement.side==='free'||core.busy())return
       const p=screen.getCursorScreenPoint(),b=win.getBounds()
       const inside=sidebar.inside(p,b,folded,placement)
       if(inside!==folded)return
     }
     layout(value===true,screen.getDisplayMatching(win.getBounds()))
   })
   tray=new Tray(img)
   tray.setToolTip('Pane Next')
   tray.on('click',reveal)
   function chooseScreen(kind,id){
     if(quitting||picking||dragWindow)return
     const display=screen.getAllDisplays().find(d=>d.id===id)
     if(!display&&id!==null)return
     try{
       if(kind==='pane'){
         const next={...placement,display:id}
         apps.sidebar.save(next)
         placement=next
         layout(folded,display)
       }else{
         apps.sidebar.saveDock(id)
         dockDisplay=id
         positionDock(display||screen.getDisplayNearestPoint(screen.getCursorScreenPoint()))
       }
     }catch{dialog.showErrorBox('Pane','屏幕选择未完成，请重新检查显示器和保存权限。')}
   }
   let updateJob
   const watcher=require('./update-watch.cjs')(app.getPath('userData'),{
     installed,
     busy:()=>quitting||picking||!!updateJob||core.busy()||!app.isPackaged||process.platform!=='win32'||process.arch!=='x64'||
       (!installed&&app.getPath('userData')!==path.join(path.dirname(process.execPath),'PaneData')),
     offer:info=>checkUpdate(win,info)
   })
   app.once('will-quit',()=>watcher.stop())
   async function checkUpdate(owner,automatic){
     const ask=options=>dialog.showMessageBox(owner&&!owner.isDestroyed()?owner:win,{title:'Pane · GitHub Releases',...options})
     if(updateJob||picking||core.busy())return ask({message:'请等待当前操作完成，或从托盘取消更新'})
     const job=updateJob=new AbortController()
     const release=require('./releases.cjs')
     let restart=false
     try{
       picking=true
       trayMenu()
       const {stable,preview:p}=automatic||await release.check(job.signal)
       if(job.signal.aborted)return
       const detail=['当前预览 '+require('../package.json').version,'公开预览 '+(p?.tag||'未找到'),'独立稳定版 '+(stable?.tag||'未找到')+'（仅展示，保留原通道）'].join('\n')
       if(!p?.newer)return await ask({message:p?'没有更新的预览 Release':'未找到可比较的预览 Release',detail})
       if(installed){
         const choice=await release.offerInstaller(p,detail,ask,url=>shell.openExternal(url),job.signal,async()=>{
           const selected=await dialog.showOpenDialog(owner&&!owner.isDestroyed()?owner:win,{
             title:'只读核验 '+p.installerName,properties:['openFile'],filters:[{name:'Windows Installer',extensions:['msi']}]})
           return selected.canceled?null:selected.filePaths[0]
         })
         if(choice!==undefined)watcher.record(p.tag,choice)
         return
       }
       if(!p.asset)return await ask({message:'新版缺少带 SHA-256 的 Windows x64 便携包',detail})
       const home=app.getPath('userData'),base=path.dirname(process.execPath)
       if(!app.isPackaged||home!==path.join(base,'PaneData'))return await ask({message:'请使用便携版进行更新',detail})
       const consent=await ask({message:'发现新版 '+p.label+'，是否更新？',detail:detail+'\n从 You-cn-Hub/pane 下载 '+Math.ceil(p.asset.size/1048576)+' MB，校验后隔离启动自检。可从托盘取消。稍后最多再提醒一次，忽略后仍可手动检查。',buttons:['稍后','更新并验证','忽略此版'],defaultId:0,cancelId:0})
       if(job.signal.aborted)return
       watcher.record(p.tag,consent.response)
       if(consent.response!==1)return
       const result=await release.stage(p,path.dirname(base),job.signal,async()=>{
         const answer=await ask({message:'新版自检通过，如何处理？',detail:'切换会在退出后复制 PaneData。请先保存草稿。旧快捷方式和原数据保留。取消将清理本次下载。',buttons:['取消','仅保留新版','复制配置并切换'],cancelId:0,defaultId:0})
         return ['cancel','keep','activate'][answer.response]
       })
       if(result.dir){
         if(result.choice==='activate'&&!job.signal.aborted&&!core.busy()){
           await release.activate(result.dir,home)
           restart=true
         }else shell.showItemInFolder(path.join(result.dir,'Pane-Next.exe'))
       }
     }catch(e){
       await ask({type:'warning',message:job.signal.aborted?'更新已取消，原版保留':'更新未完成，原版保留',
         detail:job.signal.aborted?'没有切换版本。已结束本次更新。':/^[一-鿿]|^GitHub/.test(e.message)?e.message:'请检查网络连接、磁盘空间和目录权限，稍后重试。'})
     }finally{
       updateJob=null;picking=false;trayMenu()
       if(restart)app.quit()
     }
   }
   function trayMenu(){
     const primary=screen.getPrimaryDisplay().id
     const displays=screen.getAllDisplays()
     const options=kind=>displays.map((d,i)=>({
       label:(i+1)+' · '+(d.label||'显示器').replaceAll('&','&&')+(d.id===primary?' · 主屏':'')+' · '+Math.round(d.scaleFactor*100)+'%',
       click:()=>chooseScreen(kind,d.id)
     }))
     tray.setContextMenu(Menu.buildFromTemplate([
       {label:'设置终端',click:controls.open},{label:'显示 Pane',click:reveal},{label:'收起',click:()=>layout(true)},
       {label:'Pane 所在屏幕',submenu:options('pane')},
       {label:'Dock 所在屏幕',submenu:[...options('dock'),{type:'separator'},{label:'启动时跟随鼠标',click:()=>chooseScreen('dock',null)}]},
       {label:installed?'自动检查 GitHub 安装版更新':'自动检查 GitHub 更新',type:'checkbox',checked:watcher.enabled,enabled:!updateJob,
         click:item=>{
           try{watcher.enable(item.checked)}
           catch{dialog.showErrorBox('Pane','未能保存更新偏好，请检查配置目录权限');trayMenu()}
         }},
       updateJob?{label:'取消 GitHub 更新',click:()=>updateJob?.abort()}:{label:'检查 GitHub 更新',click:()=>checkUpdate(win)},
       {label:'退出 Pane',click:()=>app.quit()}
     ]))
   }
   trayMenu()
   for(const e of ['display-added','display-removed','display-metrics-changed'])screen.on(e,()=>{
     if(!quitting){displayChanged();floats.reflow();trayMenu()}
   })
   await win.loadFile(path.join(__dirname,'index.html'))
   await win.webContents.executeJavaScript('firstLoad.then(()=>true)')
   if(process.argv.includes('--pane-self-test')){
     const start=Date.now(),steps=[]
     let stage='startup'
     function record(status){
       const report={version:app.getVersion(),status,stage,elapsed:Date.now()-start,steps}
       try{
         fs.writeFileSync(path.join(app.getPath('userData'),'pane-self-test.json'),JSON.stringify(report),{flag:'wx'})
       }catch{console.error('Self-test report unavailable')}
     }
     function mark(name){
       stage=name
       steps.push({stage,ms:Date.now()-start})
     }
     try{
       const home=app.getPath('userData')
       const link=path.join(fs.realpathSync.native(home),'test.lnk')
       if(!shell.writeShortcutLink(link,{target:process.execPath}))throw Error('shortcut')
       layout(false)
       await win.webContents.executeJavaScript("firstLoad.then(()=>document.getElementById('files').click())")
       mark('fixed-drop-coordinate')
       await win.webContents.executeJavaScript(`(()=>{
         const original=state.pins,previous=$('msg').textContent
         try{
           state.pins=['example/'.repeat(12)+'one','example/two']
           paint()
           note('')
           const button=$('pins').querySelector('.target')
           const rect=button.getBoundingClientRect()
           const dataTransfer=new DataTransfer()
           dataTransfer.items.add(new File(['demo'],'drawing.txt'))
           for(const event of ['dragover','dragleave']){
             button.dispatchEvent(new DragEvent(event,{dataTransfer,bubbles:true,cancelable:true}))
             const next=button.getBoundingClientRect()
             if(!rect.height||rect.y!==next.y||rect.height!==next.height)throw Error('Drop target moved')
           }
         }finally{state.pins=original;paint();note(previous)}
       })()`)
       mark('offline-card')
       const offline=await win.webContents.executeJavaScript(`(()=>{
           const get=id=>document.getElementById(id)
           get('openAgent').click()
           get('agentUrl').value=get('agentUrlB').value='http://127.0.0.1:8901'
           get('agentUrlB').dispatchEvent(new Event('input'))
           const result=get('agentCheck').textContent
           get('cardCheck').open=true
           get('cardJson').value=JSON.stringify({name:'fixture',capabilities:{streaming:true},supportedInterfaces:[{protocolVersion:'1.0',protocolBinding:'JSONRPC',url:'http://127.0.0.1:8901/rpc'}]})
           get('cardJson').dispatchEvent(new Event('input'))
           if(!get('cardResult').textContent.includes('未连接')||!get('agentSend').disabled)throw Error('Offline card check')
           get('agentClose').click()

           return result
         })()`)
         if(!offline.includes('相同'))throw Error('A2A preflight')
         await expectUI(win,"!$('cardJson').value&&!$('cardCheck').open",'Card cleared on close')
         // Native bounds change before Chromium consumes the layout and route messages.
         // Observe the two renderers independently, with one drag and no retries of the action.
         async function expectUI(surface,expression,label){
           mark(label)
           const deadline=Date.now()+6000
           do{
             if(await surface.webContents.executeJavaScript(expression))return
             await new Promise(resolve=>setTimeout(resolve,50))
           }while(Date.now()<deadline)
           throw Error(label)
         }
         layout(true)
         await showBar()
         await expectUI(win,"!$('edge').hidden",'Folded sidebar')
         await expectUI(barWin,"!$('dock').hidden&&!busy",'Dock ready')
         if(!folded||!win.isVisible()||!barWin.isVisible())throw Error('Independent surfaces')
         mark('monitor-selection')
         const monitorId=screen.getPrimaryDisplay().id
         chooseScreen('dock',monitorId)
         chooseScreen('pane',monitorId)
         if(apps.sidebar.loadDock()!==monitorId||apps.sidebar.load().display!==monitorId||
            screen.getDisplayMatching(barWin.getBounds()).id!==monitorId)throw Error('Monitor selection')
         chooseScreen('dock',null)
         if(apps.sidebar.loadDock()!==null)throw Error('Dock pointer reset')
         await expectUI(barWin,"!$('dock').hidden&&!busy",'Dock reposition')
         await barWin.webContents.executeJavaScript(`(()=>{
           const transfer=new DataTransfer()
           transfer.items.add(new File(['demo'],'drawing.txt'))
           document.getElementById('panelKey').dispatchEvent(new DragEvent('dragover',{dataTransfer:transfer,bubbles:true,cancelable:true}))
         })()`)
         await expectUI(win,"!$('pins').hidden&&!document.querySelector('main').hidden",'Dock file destinations')
         if(folded||!await barWin.webContents.executeJavaScript("!$('dock').hidden"))throw Error('Dock visibility after hover')
         layout(true)
         await expectUI(win,"!$('edge').hidden",'Sidebar before four-square click')
         await barWin.webContents.executeJavaScript("$('panelKey').click()")
         await expectUI(win,"!document.querySelector('main').hidden",'Pane restored by Dock')
         if(folded||!barWin.isVisible())throw Error('Dock and Pane coexistence')
         mark('scene-selection')
         const sceneOk=await win.webContents.executeJavaScript(`(()=>{
           const before=state
           state={...before,apps:[{id:1,name:'Sample',exe:'sample.exe',sceneReady:1}],groups:[{name:'Studio',id:1,ids:[1]}]}
           groupFilter=1
           $('scene').click()
           const ok=$('sceneBox').open&&$('sceneList').querySelector('input').checked&&!$('sceneRun').disabled
           $('sceneCancel').click()
           state=before;groupFilter=0
           return ok
         })()`)
         if(!sceneOk)throw Error('Scene selection')
         mark('note-focus')
         win.focus()
         await win.webContents.executeJavaScript("$('quickNote').click();$('clipLink').focus()")
         await expectUI(win,"document.activeElement===$('clipLink')&&document.hasFocus()",'Note focus')
         const point=await win.webContents.executeJavaScript(`(async()=>{
           const button=$('clipLink')
           button.scrollIntoView({block:'nearest'})
           await Promise.allSettled($('noteBox').getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished))
           await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
           let previous
           for(let i=0;i<90;i++){
             const b=button.getBoundingClientRect()
             const x=Math.round(b.x+b.width/2),y=Math.round(b.y+b.height/2)
             if(x===previous?.x&&y===previous?.y&&document.hasFocus()&&!button.disabled&&document.elementFromPoint(x,y)===button){
               button.addEventListener('click',e=>{if(e.isTrusted)button.dataset.testClick='yes'},{once:true})
               $('noteBox').addEventListener('note-clip',()=>{button.dataset.testReply='yes'},{once:true})
               return {x,y}
             }
             previous={x,y}
             await new Promise(r=>requestAnimationFrame(r))
           }
           throw Error('Note link button not ready')
         })()`)
         for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...point,button:'left',clickCount:1})
         await expectUI(win,"$('clipLink').dataset.testClick==='yes'",'Trusted link click')
         await expectUI(win,"$('clipLink').dataset.testReply==='yes'",'Clipboard reply')
         await expectUI(win,"$('noteDraft').value==='<https://example.test/fixture>'",'Trusted link capture')
         mark('note-refresh')
         const noteDir=path.join(fs.realpathSync.native(home),'sample-vault')
         fs.mkdirSync(noteDir)
         fs.writeFileSync(path.join(noteDir,'设计.md'),'sample')
         await mainVault.scan(noteDir)
         fs.writeFileSync(path.join(noteDir,'设计二.md'),'sample')
         const noteOk=await win.webContents.executeJavaScript(`(async()=>{
           $('noteDraft').value='sample'
           $('noteDraft').dispatchEvent(new Event('input'))
           const original=api.pickVault
           const visible=$('noteBox').open&&!$('noteSave').disabled&&typeof original==='function'
           vaultData={label:'demo',rows:[{id:'a',name:'设计.md'},{id:'b',name:'other.md'}]}
           $('vaultQuery').value='设计'
           $('vaultQuery').dispatchEvent(new Event('input'))
           $('vaultResults').value='a'
           $('vaultResults').dispatchEvent(new Event('change'))
           const ok=visible&&$('vaultResults').options.length===2&&$('noteSave').textContent.includes('核对')
           await $('refreshVault').onclick()
           const refreshed=$('vaultResults').options.length===3&&!$('vaultResults').value&&$('noteDraft').value==='sample'&&$('vaultQuery').value==='设计'
           $('vaultQuery').value='sample'
           await $('bodySearch').onclick()
           const found=$('vaultResults').options.length===3&&!$('vaultResults').value&&$('noteDraft').value==='sample'
           $('noteCancel').click()
           return ok&&refreshed&&found
         })()`)
         if(!noteOk)throw Error('Note entry')
         await win.webContents.executeJavaScript("$('webManage').click()")
         await expectUI(win,"$('webList').textContent.includes('暂无')",'Bookmark list')
         await win.webContents.executeJavaScript("$('webUrl').value='https://example.test/fixture';$('webTitle').value='网站样例';$('webSave').click()")
         await expectUI(win,"$('webList').textContent.includes('网站样例')",'Bookmark saved')
         await expectUI(barWin,"window.webEntries?.().length===1",'Bookmark sync')
         await barWin.webContents.executeJavaScript("$('dockQuery').value='网页:样例';$('dockQuery').oninput()")
         await expectUI(barWin,"$('dock').textContent.includes('网站样例')",'Bookmark Dock search')
         await win.webContents.executeJavaScript("$('webClose').click()")
         const state=await core.request({op:'drop',paths:[link,__filename]})
       if(state.rows.length!==2)throw Error(JSON.stringify(state.errors))
       await win.webContents.executeJavaScript("document.getElementById('reload').onclick()")
       await expectUI(barWin,'state.rows.length===2','Shared shelf')
       await win.webContents.executeJavaScript("$('showDock').click()")
       await expectUI(win,"$('showDock').getAttribute('aria-pressed')==='false'",'Hide Dock')
       if(barWin||!win.isVisible())throw Error('Independent Dock toggle')
       await win.webContents.executeJavaScript("$('showDock').click()")
       await expectUI(win,"$('showDock').getAttribute('aria-pressed')==='true'",'Show Dock')
       await barReady
       if(!barWin?.isVisible()||!win.isVisible())throw Error('Restore Dock')
       const ui=await win.webContents.executeJavaScript("document.getElementById('items').innerText")
       if(!['启动','打开','定位'].every(t=>ui.includes(t)))throw Error(ui)
       // Exercise the actual IPC/preload bridge in the disposable self-test profile.
       mark('detached-windows')
       const float=(op,key='')=>win.webContents.executeJavaScript('window.pane.float('+JSON.stringify(op)+','+JSON.stringify(key)+')')
       const group=await win.webContents.executeJavaScript("window.pane.saveGroup(0,'演示分组',[])")
       const groupKey='apps:'+group.active
       const checkFloat=async(key,expression)=>{
         await float('open',key)
         const surface=floats.entries().find(e=>e.key===key)?.window
         if(!surface?.isVisible())throw Error('Missing float '+key)
         await expectUI(surface,'!busy&&document.body.dataset.float==='+JSON.stringify(key)+'&&('+expression+')','Float '+key)
         return surface
       }
       const files=await checkFloat('files',"!applications&&state.rows.length===2&&!$('pins').hidden")
       await checkFloat('apps','applications&&!floatGroup')
       await checkFloat('inbox',"$('inbox').open")
       await checkFloat(groupKey,"$('paneTitle').textContent==='演示分组'")
       if((await float('open','files')).length!==4)throw Error('Duplicate float')
       if(!await files.webContents.executeJavaScript("window.pane.restore({}).then(()=>false,()=>true)"))throw Error('Float write access')
       await files.webContents.executeJavaScript("$('quickNote').click()")
       let blocked=false
       try{await float('merge')}catch{blocked=true}
       if(!blocked||floats.keys().length!==4)throw Error('Pending draft lost')
       await files.webContents.executeJavaScript("$('noteCancel').click()")
       await win.webContents.executeJavaScript('window.pane.dropGroup('+group.active+')')
       if(floats.keys().includes(groupKey))throw Error('Orphan group')
       await files.webContents.executeJavaScript("$('floatClose').click()")
       await expectUI(win,"$('floatFiles').getAttribute('aria-pressed')==='false'",'Close child')
       if(floats.keys().length!==2||(await float('merge')).length||!win.isVisible()||!barWin?.isVisible())throw Error('Merge windows')
       if(process.platform==='win32'){
         mark('native-window-requests')
         const {native}=require('./focus.cjs')
         const title='Pane fixture '+require('node:crypto').randomUUID()
         const sample=new BrowserWindow({title,width:220,height:120,show:false,skipTaskbar:true})
         const other=new BrowserWindow({title:title+' other',width:220,height:120,show:false,skipTaskbar:true})
         try{
           sample.showInactive()
           other.showInactive()
           const key=sample.getNativeWindowHandle().readBigUInt64LE()+'-'+process.pid+'-'
           const row=(await native(process.execPath)).find(r=>r.id.startsWith(key)&&r.title===title)
           if(!row)throw Error('Missing window fixture')
           sample.setTitle(title+' changed')
           await require('node:assert/strict').rejects(native(process.execPath,row.id,'close'))
           if(sample.isDestroyed())throw Error('Stale title')
           sample.setTitle(title)
           await native(process.execPath,row.id,'minimize')
           for(let i=0;i<40&&!sample.isMinimized();i++)await new Promise(r=>setTimeout(r,50))
           if(!sample.isMinimized())throw Error('Native minimize')
           await native(process.execPath,row.id,'close')
           for(let i=0;i<40&&!sample.isDestroyed();i++)await new Promise(r=>setTimeout(r,50))
           if(!sample.isDestroyed()||other.isDestroyed()||other.isMinimized())throw Error('Individual window close')
         }finally{
           for(const surface of [sample,other])if(!surface.isDestroyed())surface.destroy()
         }
       }
       const calls=[]
       const check=async (id,ok,locate=false)=>require('./access.cjs')({id,core,locate,confirm:async d=>ok&&d.includes(process.execPath),shell:{readShortcutLink:f=>shell.readShortcutLink(f),openPath:f=>{calls.push(f);return ''},showItemInFolder:f=>calls.push(f)}})
       const id=state.rows[0].id
       await check(id,false);await check(id,true);await check(id,false,true)
       if(calls.length!==2||calls.some(f=>f!==link))throw Error('dispatch')
       fs.appendFileSync(link,'x')
       await require('assert').rejects(check(id,true),/变化/)
       await require('assert').rejects(check(-1,true),/失效/)
       mark('batch-stop')
       const out=path.join(home,'batch-out')
       fs.mkdirSync(out)
       await core.request({op:'pin',paths:[out]})
       const sources=['first.bin','second.bin'].map((name,i)=>{
         const file=path.join(home,name)
         fs.writeFileSync(file,Buffer.alloc(i?16:16777216))
         return file
       })
       const batch=await core.request({op:'drop',paths:sources})
       await win.webContents.executeJavaScript(`(async()=>{
         await $('reload').onclick()
         $('files').click()
         selected.clear()
         for(const id of ${JSON.stringify(batch.added)})selected.add(id)
         summary()
         api.copyProgress(p=>{
           if(p.index===1&&$('send').textContent.includes('停止复制'))$('send').click()
         })
         await $('send').onclick()
       })()`)
       if(fs.readdirSync(out).length)throw Error('Stop before publishing current copy')
       fs.renameSync(out,out+'-original')
       fs.mkdirSync(out)
       await win.webContents.executeJavaScript("$('reload').onclick()")
       await expectUI(win,"state.disabled.length===1&&$('pins').textContent.includes('需重新固定')",'Replaced pin in file view')
       record('pass')
       app.exit(0)
     }catch(e){record('fail');console.error('Self-test stage:',stage,e);app.exit(2)}
     return
   }
   layout(false)
   if(!welcome&&await win.webContents.executeJavaScript("localStorage.getItem('dock')!=='off'"))await showBar()
   if(!welcome)await floats.restore()
   watcher.start()
   incomingReady=true
   deliverIncoming()
   if(welcome){
     win.focus()
     win.webContents.send('welcome')
   }
 }).catch(e=>{dialog.showErrorBox('Pane 启动失败',e.message);app.exit(1)})
 app.on('before-quit',e=>{
   if(core?.busy()||picking){e.preventDefault();dialog.showErrorBox('Pane','当前操作结束后再退出');return}
   quitting=true
   floats?.stop()
   clipHistory?.close()
   services?.close()
   clearInterval(inboxTimer);inbox?.close()
   quota?.('disconnect')
   agentSession('disconnect')
   clearInterval(watch)
   globalShortcut.unregisterAll()
   core?.close()
 })
}
