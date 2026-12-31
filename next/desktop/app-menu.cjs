const {BrowserWindow,screen,ipcMain}=require('electron')
const path=require('node:path')
const {native}=require('./focus.cjs')
async function target(r){
 if(!r.exe||r.review||r.args||r.exe.toLowerCase()===process.execPath.toLowerCase())return
 const rows=await native(r.exe,'list','scan')
 if(rows.length===1&&rows[0].safe&&rows[0].state==='visible')return rows[0]
}
module.exports=async function menu(r,current){
 const point=screen.getCursorScreenPoint(),area=screen.getDisplayNearestPoint(point).workArea
 const item=await target(r).catch(()=>null)
 const width=254,height=132
 const popup=new BrowserWindow({width,height,show:false,frame:false,resizable:false,transparent:true,
   skipTaskbar:true,alwaysOnTop:true,hasShadow:false,
   x:Math.max(area.x,Math.min(point.x-12,area.x+area.width-width)),
   y:Math.max(area.y,Math.min(point.y-12,area.y+area.height-height)),
   webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'menu-preload.cjs')}})
 const result=await new Promise(resolve=>{
   const finish=value=>{
     ipcMain.removeListener('app-choice',choose)
     resolve(value)
     if(!popup.isDestroyed())popup.destroy()
   }
   function choose(event,value){
     if(!popup.isDestroyed()&&event.senderFrame===popup.webContents.mainFrame&&popup.isFocused())finish(value)
   }
   ipcMain.on('app-choice',choose)
   popup.once('closed',()=>finish(null))
   popup.once('blur',()=>finish(null))
   popup.webContents.setWindowOpenHandler(()=>({action:'deny'}))
   popup.webContents.on('will-navigate',e=>e.preventDefault())
   popup.loadFile(path.join(__dirname,'app-menu.html')).then(()=>{
     if(popup.isDestroyed())return
     popup.webContents.send('app-label',r.name,item?item.id.split('-')[1]:null)
     popup.show()
   }).catch(()=>finish(null))
 })
 const latest=current()
 if(!latest||latest.exe!==r.exe||latest.review!==r.review||latest.args!==r.args)return false
 if(result==='end'&&item){
   if((await target(latest))?.id!==item.id)throw Error('目标窗口已变化')
   await native(r.exe,item.id,'end')
 }
 return result==='start'
}
