const {app,BaseWindow,BrowserWindow,ipcMain,dialog,screen,Tray,Menu,nativeImage,globalShortcut,shell}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const position=require('./position.cjs')
const bridge=require('./bridge.cjs')
const launcher=require("./launcher.cjs")
let glass,apps,win,tray,core,folded=false,shortcut=false,quitting=false,picking=false,pins=[]
let dock=false,transparent=false,studio=false,watch=null,asleep=false
function watchDock(enabled){
 clearInterval(watch)
 asleep=false
 if(!dock||studio||!enabled)return
 const bounds=screen.getDisplayMatching(win.getBounds()).bounds
 let outside=Date.now()
 watch=setInterval(()=>{
   if(!win||win.isDestroyed()){clearInterval(watch);return}
   const p=screen.getCursorScreenPoint(),r=win.getBounds()
   const near=position.nearDock(p,r,bounds,asleep)
   if(near||picking)outside=Date.now()
   const hide=Date.now()-outside>1050
   if(asleep!==hide){
     asleep=hide
     if(hide)glass?.hide()
     passThrough(hide)
     win.webContents.send('sleep',hide)
   }
 },65)
}
function passThrough(value){
 if(transparent===value)return
 transparent=value
 win.setIgnoreMouseEvents(value,{forward:true})
}
function layout(value,display,bar=false){
 dock=!!bar&&!value
 glass?.hide()
 studio=false;watchDock(false)
 if(!win||win.isDestroyed())return
 folded=!!value
 const monitor=display||screen.getDisplayMatching(win.getBounds())
 passThrough(false)
 win.setBounds(position(monitor.workArea,folded,dock,studio))
 win.webContents.send('layout',folded,shortcut,dock)
 win.showInactive()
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
let pendingScan,scanId=0
async function handle(event,msg){
 if(event.senderFrame!==win.webContents.mainFrame)throw Error('无效窗口')
 if(picking||core.busy())throw Error('请等待当前操作完成')
 const {op,target,ids,paths,mode,raw,token,choice}=msg
 let request,report
 if(op==='auditApps'){
   picking=true
   try{
     const rows=await apps.audit()
     pendingScan={audit:rows}
     return {audit:true,token:++scanId,scan:rows.map(({old,next,error})=>({
       name:old.name,source:old.source,previous:old.exe,exe:next?.exe,args:next?.args,cwd:next?.cwd,error,status:error?'需检查':'可修复'
     }))}
   }finally{picking=false}
 }else if(op==='commitScan'){
   if(!pendingScan||token!==scanId)throw Error('预览已过期，请重新扫描')
   if(pendingScan.audit){
     report=apps.repairBatch(pendingScan.audit,ids)
     report.repaired=true
   }else report=apps.commit(pendingScan,ids,msg.groupId)
   pendingScan=null
   request={op:'list'}
 }else if(op==='cancelScan'){
   if(token===scanId)pendingScan=null
   return null
 }else if(op==='saveGroup'||op==='dropGroup'){
   if(!Number.isSafeInteger(msg.groupId))throw Error('分组编号无效')
   const active=op==='saveGroup'?apps.saveGroup(msg.groupId,msg.title,ids):0
   if(op==='dropGroup')apps.dropGroup(msg.groupId)
   return {active,groups:apps.groups()}
 }else if(['desktop','folder','launchApp','showApp','removeApp','favoriteApp','moveApp','quitPane'].includes(op)){
   if(op==='quitPane'){app.quit();return null}
   if(op==='desktop'||op==='folder'){
     picking=true
     try{
       let roots=[app.getPath('desktop')]
       if(process.env.PUBLIC)roots.push(path.join(process.env.PUBLIC,'Desktop'))
       let found=op==='desktop'?await launcher.scan(roots,false):null
       if(!found?.files.length){
         const counts=new Map()
         for(const item of apps.list()){
           const dir=path.dirname(item.source)
           counts.set(dir,(counts.get(dir)||0)+1)
         }
         const preferred=[...counts].filter(([dir,n])=>n>1&&/^[a-z]:/i.test(dir)&&fs.existsSync(dir)).sort((a,b)=>b[1]-a[1])[0]
         const d=await dialog.showOpenDialog(win,{properties:['openDirectory'],defaultPath:preferred?.[0]||roots[0],
           title:found?'桌面未找到快捷方式，请选择存放目录（含子目录）':'导入本目录及子目录的快捷方式'})
         if(d.canceled)return null
         found=await launcher.scan(d.filePaths,true)
       }
       if(found.errors.length)await dialog.showMessageBox(win,{message:'部分目录不可读',detail:found.errors.slice(0,8).join('\n')})
       if(!found.files.length)throw Error('未找到 .lnk 快捷方式，请选其他文件夹')
       pendingScan=await apps.inspect(found.files)
       return {scan:pendingScan.map(({name,exe,source,error,status})=>({name,exe,source,error,status})),token:++scanId}
     }finally{picking=false}
   }else{
     const id=ids?.[0]
     if(!Number.isSafeInteger(id))throw Error('无效应用')
     const r=apps.get(id)
     if(!r)throw Error('应用已移除')
     if(op==='moveApp'){apps.move(id,ids[1],msg.after===true);request={op:'list'}}
     else if(op==='favoriteApp'){apps.toggle(id);request={op:'list'}}
     else if(op==='removeApp'){apps.remove(id);request={op:'list'}}
     else if(!fs.statSync(r.exe,{throwIfNoEntry:false})?.isFile()){
       picking=true
       try{
         const fixed=await apps.repair(id,async(old,next)=>{
           const answer=await dialog.showMessageBox(win,{
             type:'question',message:'找不到 '+old.name+'，是否更新启动位置？',
             detail:['原程序：'+old.exe,'快捷方式：'+old.source,'新程序：'+next.exe,'参数：'+(next.args||'无'),'工作目录：'+next.cwd,'只更新记录，再次点击才会启动。'].join('\n'),
             buttons:['取消','更新位置'],defaultId:0,cancelId:0})
           return answer.response===1
         })
         if(!fixed)return null
         request={op:'list'}
       }catch(e){
         await dialog.showMessageBox(win,{type:'warning',message:'未更新 '+r.name,detail:e.message})
         return null
       }finally{picking=false}
     }
     else if(op==='showApp'){shell.showItemInFolder(r.exe);return null}
     else{
       picking=true
       try{
         const answer=await dialog.showMessageBox(win,{message:'启动 '+r.name+'？',detail:r.exe+'\n参数：'+(r.args||'无')+'\n工作目录：'+r.cwd,buttons:['取消','启动'],defaultId:0,cancelId:0})
         if(answer.response===1)await launcher.launch(r)
         return null
       }finally{picking=false}
     }
   }
 }else if(op==='export'){
   picking=true
   try{
     const {parseConfig}=await import('./config.mjs')
     const body=JSON.stringify(parseConfig(raw))
     const result=await dialog.showSaveDialog(win,{defaultPath:'Pane-Settings-'+Date.now()+'.json',filters:[{name:'JSON',extensions:['json']}]})
     if(result.canceled)return false
     if(!/\.json$/i.test(result.filePath))throw Error('请使用 .json 文件名')
     await fs.promises.writeFile(result.filePath,body,{flag:'wx',mode:0o600})
     return true
   }finally{picking=false}
 }else if(op==='pin'||op==='pick'){
   picking=true
   try{
     let result
     if(op==='pick' && process.platform==='win32'){
       const execFile=require('node:util').promisify(require('node:child_process').execFile)
       const owner=win.getNativeWindowHandle().readUInt32LE(0).toString()
       const {stdout}=await execFile(path.join(__dirname,'Picker.exe'),[owner],{windowsHide:true,encoding:'utf8'})
       if(!stdout)return null
       result={filePaths:stdout.split('\n')}
     }else result=await dialog.showOpenDialog(win,{properties:op==='pin'?['openDirectory']:['openFile','multiSelections']})
     if(result.canceled)return null
     request={op:op==='pin'?'pin':'drop',paths:result.filePaths}
   }finally{picking=false}
 }else if(op==='openItem'||op==='locate'){
   picking=true
   try{
     await require('./access.cjs')({id:ids?.[0],locate:op==='locate',core,shell,
       confirm:async detail=>(await dialog.showMessageBox(win,{type:'question',message:'确认打开此项？',detail,buttons:['取消','打开'],defaultId:0,cancelId:0})).response===1})
     return null
   }finally{picking=false}
 }else if(op==='open'){
   if(!pins.includes(target)||!fs.statSync(target).isDirectory())throw Error('目录不可用')
   const err=await shell.openPath(target)
   if(err)throw Error(err)
   return null
 }else if(['list','remove','send','review','unpin','drop','resolve','apply','restore','preview'].includes(op)){
   request={op,ids,target,paths,mode,raw,currentDock:msg.currentDock,token,choice,interactive:true}
 }else throw Error('无效操作')
 if(request.op==='drop'&&!request.target&&Array.isArray(request.paths)){
   const links=request.paths.filter(f=>typeof f==='string'&&/\.lnk$/i.test(f)&&path.isAbsolute(f))
   if(links.length){
     picking=true
     try{
       report=await apps.add(links)
       if(report.skipped.length)await dialog.showMessageBox(win,{message:report.notice,detail:report.skipped.slice(0,12).join('\n')})
       request.paths=request.paths.filter(f=>!links.includes(f))
     }finally{picking=false}
   }
 }
 const state=await core.request(request)
 state.apps=apps.list()
 state.groups=apps.groups()
 if(report){state.notice=report.notice;state.imported=!report.repaired;state.group=report.group||0}
 if(state.pins)pins=state.pins.filter(p=>!state.disabled.includes(p))
 return state
}
if(app.isPackaged&&fs.existsSync(path.join(process.resourcesPath,'portable.flag'))){
 const data=process.argv.includes('--pane-self-test')?fs.mkdtempSync(path.join(require('os').tmpdir(),'pane-test-')):path.join(path.dirname(process.execPath),'PaneData')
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
if(!app.requestSingleInstanceLock())app.quit()
else{
 app.on('second-instance',()=>{if(win)reveal()})
 app.whenReady().then(async()=>{
   apps=launcher.library(app.getPath("userData"),shell)
   core=bridge(path.join(app.getPath('userData'),'p2-shelf'))
   const img=icon()
   win=new BrowserWindow({...position(screen.getPrimaryDisplay().workArea,false),show:false,frame:false,transparent:true,
    resizable:false,alwaysOnTop:true,skipTaskbar:true,icon:img,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
   win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
   win.webContents.on('will-navigate',e=>e.preventDefault())
   win.on('close',e=>{if(!quitting){e.preventDefault();layout(true)}})
   ipcMain.handle('pane',handle)
   ipcMain.handle('changeIcon',async(event,id)=>{
     if(event.senderFrame!==win.webContents.mainFrame||!Number.isSafeInteger(id)||picking||!apps.get(id))return false
     picking=true
     try{
       const icons=require('./icons.cjs')
       const item=apps.get(id)
       const choice=await dialog.showMessageBox(win,{
         message:'设置图标 · '+item.name,
         detail:'当前：'+icons.iconMode(item.customIcon)+'\n如果快捷方式显示了通用图标，可以改用 EXE 图标。选择新来源会替换当前设置。',
         buttons:['选择图片或程序','优先使用 EXE 图标','恢复自动提取','取消'],cancelId:3,defaultId:3
       })
       if(![0,1,2].includes(choice.response))return false
       let src=choice.response===1?icons.EXE_ICON:null
       if(choice.response===0){
         const result=await dialog.showOpenDialog(win,{title:'仅提取图标，不会启动程序',properties:['openFile'],filters:[{name:'图标、图片或程序',extensions:['png','ico','jpg','jpeg','exe']}]})
         if(result.canceled)return false
         src=await icons.read(result.filePaths[0],0,nativeImage)
         if(!src)throw Error('未读取到图标，原图标已保留')
       }
       apps.setIcon(id,src)
       return true
     }finally{picking=false}
   })
   ipcMain.handle('appIcon',async(event,id)=>{
     if(event.senderFrame!==win.webContents.mainFrame||!Number.isSafeInteger(id))return null
     const r=apps.get(id)
     if(!r)return null
     return require('./icons.cjs').resolve(r,{app,shell,nativeImage})
   })
   const canBlur=process.platform==='win32'&&Number(require('node:os').release().split('.')[2])>=22621
   glass=require('./glass.cjs').backdrop(win,BaseWindow,canBlur)
   win.on('hide',glass.hide)
   win.on('minimize',glass.hide)
   win.on('closed',glass.close)
   win.webContents.on('render-process-gone',glass.hide)
   ipcMain.on('glass',(e,rect)=>{
     if(e.senderFrame!==win.webContents.mainFrame||!dock||asleep||quitting)return
     if(!canBlur&&rect?.blur)e.sender.send('glass-unavailable')
     glass.update(rect)
   })
   ipcMain.on('dock',(e,value)=>{
     if(e.senderFrame===win.webContents.mainFrame&&!picking)layout(false,null,value===true)
   })
   ipcMain.on('appearance',(e,open,auto)=>{
     if(!dock||e.senderFrame!==win.webContents.mainFrame)return
     if(studio!==(open===true)){
       studio=open===true
       const area=screen.getDisplayMatching(win.getBounds()).workArea
       win.setBounds(position(area,false,true,studio))
     }
     passThrough(false)
     watchDock(auto===true)
   })
   ipcMain.on('pass',(e,value)=>{
     if(dock&&!asleep&&e.senderFrame===win.webContents.mainFrame)passThrough(value===true)
   })
   ipcMain.on('fold',(e,value)=>{if(e.sender===win.webContents&&!picking)layout(value)})
   tray=new Tray(img)
   tray.setToolTip('Pane Next')
   tray.on('click',reveal)
   tray.setContextMenu(Menu.buildFromTemplate([{label:'显示暂存架',click:reveal},{label:'收起',click:()=>layout(true)},{label:'退出 Pane',click:()=>app.quit()}]))
   for(const [key,label] of [['CommandOrControl+Shift+Space','Ctrl + Shift + 空格'],['Alt+Shift+Space','Alt + Shift + 空格'],['Control+Alt+P','Ctrl + Alt + P']]){
     try{if(globalShortcut.register(key,reveal)){shortcut=label;break}}catch{}
   }
   for(const e of ['display-added','display-removed','display-metrics-changed'])screen.on(e,()=>layout(folded,null,dock))
   await win.loadFile(path.join(__dirname,'index.html'))
   if(process.argv.includes('--pane-self-test')){
     try{
       const home=app.getPath('userData')
       const link=path.join(home,'test.lnk')
       if(!shell.writeShortcutLink(link,{target:process.execPath}))throw Error('shortcut')
       await new Promise(resolve=>setTimeout(resolve,700))
       const state=await core.request({op:'drop',paths:[link,__filename]})
       if(state.rows.length!==2)throw Error(JSON.stringify(state.errors))
       const actions=await win.webContents.executeJavaScript("window.pane.list('glass').then(()=>document.getElementById('reload').click())")
       await new Promise(resolve=>setTimeout(resolve,600))
       const ui=await win.webContents.executeJavaScript("document.getElementById('items').innerText")
       if(!['启动','打开','定位'].every(t=>ui.includes(t)))throw Error(ui)
       const calls=[]
       const check=async (id,ok,locate=false)=>require('./access.cjs')({id,core,locate,confirm:async d=>ok&&d.includes(process.execPath),shell:{readShortcutLink:f=>shell.readShortcutLink(f),openPath:f=>{calls.push(f);return ''},showItemInFolder:f=>calls.push(f)}})
       const id=state.rows[0].id
       await check(id,false);await check(id,true);await check(id,false,true)
       if(calls.length!==2||calls.some(f=>f!==link))throw Error('dispatch')
       fs.appendFileSync(link,'x')
       await require('assert').rejects(check(id,true),/变化/)
       await require('assert').rejects(check(-1,true),/失效/)
       app.exit(0)
     }catch(e){console.error(e);app.exit(2)}
     return
   }
   layout(false,null,dock)
 }).catch(e=>{dialog.showErrorBox('Pane 启动失败',e.message);app.exit(1)})
 app.on('before-quit',e=>{
   if(core?.busy()||picking){e.preventDefault();dialog.showErrorBox('Pane','当前操作结束后再退出');return}
   quitting=true
   glass?.close()
   clearInterval(watch)
   globalShortcut.unregisterAll()
   core?.close()
 })
}
