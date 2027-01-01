'use strict'
const limit=8
const appOps=new Set(['pick','drop','launchApp','newApp','appMenu','manageWindow','showApp','moveApp','removeApp','favoriteApp',
 'renameEntry','scene','catalog','auditApps','commitScan','cancelScan','desktop','folder'])
const fileOps=new Set(['pick','drop','pin','unpin','open','openItem','locate','locateCopy','verifyPair','remove','review','renew','send',
 'resolve','pickVault','refreshVault','buildIndex','pauseIndex','indexProgress','clearIndex','searchNotes','openNote','cancelNotes','captureNote'])
function valid(key,groups){
 if(['apps','files','inbox'].includes(key))return true
 if(typeof key!=='string'||!/^apps:[1-9]\d{0,15}$/.test(key))return false
 const id=Number(key.slice(5))
 return Number.isSafeInteger(id)&&groups.some(g=>g.id===id)
}
// Trust the registered native window, never a renderer-supplied hash or mode.
function request(key,msg){
 if(msg.op==='list')return {op:'list'}
 if(key==='inbox'||!(key==='files'?fileOps:appOps).has(msg.op))throw Error('请在 Pane 主窗中操作')
 if(key==='files')return {...msg,appDrop:false,appsOnly:false,groupId:0}
 if(msg.op==='drop'&&(msg.target||!Array.isArray(msg.paths)||msg.paths.some(p=>typeof p!=='string'||!/\.(exe|lnk)$/i.test(p))))
   throw Error('请把程序和快捷方式拖到软件窗，其他文件拖到文件窗')
 const groupId=key==='apps'?msg.groupId:Number(key.slice(5))
 return {...msg,groupId,appDrop:true,appsOnly:true}
}
function storage(db){
 db.exec('CREATE TABLE IF NOT EXISTS float_layout(id INTEGER PRIMARY KEY CHECK(id=1),settings TEXT NOT NULL)')
 const read=db.prepare('SELECT settings FROM float_layout WHERE id=1')
 const write=db.prepare('INSERT OR REPLACE INTO float_layout VALUES(1,?)')
 return {
   load(){
     try{
       const rows=JSON.parse(read.get()?.settings||'[]')
       return Array.isArray(rows)?rows:[]
     }catch{return []}
   },
   save:rows=>write.run(JSON.stringify(rows)),
   close:()=>db.close()
 }
}
const clamp=(n,max)=>Math.min(max,Math.max(0,n))
// Use fractions of the available travel, so either screen edge stays reachable after DPI changes.
function rect(key,area,x,y){
 const width=Math.min(368,area.width),height=Math.min(key==='inbox'?492:536,area.height)
 return {width,height,x:area.x+clamp(Math.round(x-area.x),area.width-width),
   y:area.y+clamp(Math.round(y-area.y),area.height-height)}
}
function anchor(display,b){
 const a=display.workArea
 return {display:display.id,x:(b.x-a.x)/Math.max(1,a.width-b.width),y:(b.y-a.y)/Math.max(1,a.height-b.height)}
}
function place(key,a,saved,cursor,occupied){
 const {width:w,height:h}=rect(key,a,a.x,a.y)
 if(cursor)return rect(key,a,cursor.x-w/2,cursor.y-25)
 if(saved)return rect(key,a,a.x+(a.width-w)*saved.x,a.y+(a.height-h)*saved.y)
 // Prefer an uncovered slot beside Pane. A cascade keeps title bars accessible on small screens.
 const candidates=[]
 const left=a.x+12,top=a.y+20,right=a.x+a.width-w-12,bottom=a.y+a.height-h-16
 const step=occupied.length*32
 for(const y of [top+step,bottom,top])for(const x of [right-w-8,left,right,left+step,right-step])
   candidates.push(rect(key,a,x,y))
 const overlap=b=>occupied.reduce((total,t)=>total+
   Math.max(0,Math.min(b.x+w,t.x+t.width)-Math.max(b.x,t.x))*
   Math.max(0,Math.min(b.y+h,t.y+t.height)-Math.max(b.y,t.y)),0)
 return candidates.sort((b,c)=>overlap(b)-overlap(c))[0]
}
function create({screen,store,groups,owner,make,load,notify,canClose,onError}){
 const live=new Map(),saved=new Map(),initialGroups=groups()
 let stopping=false
 for(const row of store.load()){
   if(!valid(row?.key,initialGroups)||!Number.isSafeInteger(row.display)||
      ![row.x,row.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))continue
   saved.set(row.key,{display:row.display,x:row.x,y:row.y,open:row.open===true})
 }
 const entries=()=>[...live.values()]
 const keys=()=>entries().filter(e=>!e.loading).map(e=>e.key)
 function source(event){
   return entries().find(e=>!e.window.isDestroyed()&&event.sender===e.window.webContents&&
     event.senderFrame&&event.senderFrame===e.window.webContents.mainFrame)
 }
 function persist(changed=true){
   if(stopping)return
   try{store.save([...saved].map(([key,p])=>({key,...p})))}
   catch{onError('小窗位置保存失败，请检查数据目录是否可写')}
   if(changed)notify(keys())
 }
 function display(pose){
   return screen.getAllDisplays().find(d=>d.id===pose.display)||screen.getPrimaryDisplay()
 }
 function reflow(){
   for(const e of live.values()){
     e.drag=null
     e.window.setBounds(place(e.key,display(e.pose).workArea,e.pose))
   }
 }
 function move(e,action){
   const p=screen.getCursorScreenPoint(),win=e.window
   if(action==='start'){
     const b=win.getBounds()
     e.drag={x:p.x-b.x,y:p.y-b.y}
   }else if(e.drag&&action==='cancel'){
     e.drag=null
     win.setBounds(place(e.key,display(e.pose).workArea,e.pose))
   }else if(e.drag&&(action==='move'||action==='end')){
     const d=screen.getDisplayNearestPoint(p),b=rect(e.key,d.workArea,p.x-e.drag.x,p.y-e.drag.y)
     win.setBounds(b)
     if(action==='end'){
       e.drag=null
       e.pose=anchor(d,b)
       saved.set(e.key,{...e.pose,open:true})
       persist(false)
     }
   }
 }
 function remove(e){
   if(live.get(e.key)!==e)return
   live.delete(e.key)
   saved.set(e.key,{...e.pose,open:false})
   if(!e.window.isDestroyed())e.window.destroy()
 }
 async function guard(list){
   await Promise.all(list.map(e=>e.ready))
   const safe=await Promise.all(list.map(e=>canClose(e.window)))
   if(!safe.every(Boolean))throw Error('请先完成小窗中的操作或关闭对话框')
 }
 async function open(key,atCursor,restoring){
   if(live.size>=limit)throw Error('最多同时打开 '+limit+' 个小窗，请先合并或关闭一个')
   const old=saved.get(key),point=screen.getCursorScreenPoint()
   const d=!atCursor&&old?display(old):screen.getDisplayNearestPoint(point)
   const used=[owner,...entries().map(e=>e.window)].map(w=>w.getBounds())
   const bounds=place(key,d.workArea,old,atCursor?point:null,used)
   const win=make(bounds)
   const e={key,window:win,pose:old&&!atCursor?old:anchor(d,bounds),loading:true}
   live.set(key,e)
   // Persist the requested layout before Chromium starts so an immediate exit can restore it.
   saved.set(key,{...e.pose,open:true})
   if(!restoring)persist(false)
   win.on('close',event=>{
     if(stopping)return
     event.preventDefault()
     action('close',key).catch(err=>onError(err.message))
   })
   win.on('closed',()=>{
     if(stopping||live.get(key)!==e)return
     remove(e)
     persist()
   })
   e.ready=(async()=>{
     try{
       await load(win,key)
       if(stopping||live.get(key)!==e)return
       e.loading=false
       if(restoring)win.showInactive()
       else win.show()
       notify(keys())
     }catch(err){
       remove(e)
       if(!stopping){persist();throw err}
     }
   })()
   await e.ready
 }
 async function action(op,key,atCursor=false,child){
   if(stopping)throw Error('Pane 正在退出')
   if(op==='list')return keys()
   if(child&&(child.key!==key||!['close','focus'].includes(op)))throw Error('请在 Pane 主窗中管理小窗')
   if(op==='merge'){
     const all=entries()
     await guard(all)
     for(const e of all)remove(e)
     persist()
     return keys()
   }
   if(!valid(key,groups()))throw Error('小窗或分组不存在')
   const e=live.get(key)
   if(op==='close'){
     if(e){await guard([e]);remove(e);persist()}
   }else if(op==='focus'||op==='open'){
     if(e){
       await e.ready
       if(live.get(key)===e){if(e.window.isMinimized())e.window.restore();e.window.show();e.window.focus()}
     }else if(op==='open')await open(key,atCursor===true,false)
   }else throw Error('无效的小窗操作')
   return keys()
 }
 async function restore(){
   for(const [key,p] of [...saved]){
     if(stopping||live.size>=limit)break
     if(!p.open||live.has(key)||!valid(key,groups()))continue
     try{await open(key,false,true)}catch{onError('小窗恢复失败，可在 Pane 中重新打开')}
   }
 }
 function prune(current){
   let changed=false
   for(const e of entries())if(!valid(e.key,current)){remove(e);changed=true}
   for(const key of saved.keys())if(!valid(key,current)){saved.delete(key);changed=true}
   if(changed)persist()
 }
 return {entries,keys,source,move,reflow,action,restore,prune,
   checkGroup:id=>guard(entries().filter(e=>e.key==='apps:'+id)),
   stop(){stopping=true;store.close()}}
}
module.exports={valid,request,storage,anchor,place,create}
