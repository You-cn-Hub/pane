const {contextBridge,ipcRenderer,webUtils}=require('electron')
ipcRenderer.on('pane-optics',(_,prefs)=>{
 const style=document.documentElement.style
 style.setProperty('--separate-fill',prefs.alpha===null?'':prefs.alpha+'%')
 style.setProperty('--separate-frost',prefs.blur===null?'':prefs.blur*.3+'%')
 style.setProperty('--separate-softness',prefs.blur===null?'':prefs.blur*.32+'px')
})
// Keep clipboard access in the isolated preload. No renderer-callable read method.
window.addEventListener('DOMContentLoaded',()=>{
 const dialog=document.getElementById('noteBox')
 if(!dialog)return
 let serial=0,pending=false
 function invalidate(){
   ++serial
   pending=false
 }
 dialog.addEventListener('close',invalidate)
 document.getElementById('noteDraft').addEventListener('input',invalidate)
 window.addEventListener('blur',()=>{
   if(pending&&dialog.open)document.getElementById('noteStatus').textContent='窗口已切换，未粘贴。请重新点击。'
   invalidate()
 })
 for(const id of ['clipText','clipLink']){
   document.getElementById(id).addEventListener('click',async event=>{
     if(!event.isTrusted||!dialog.open||!document.hasFocus()||event.currentTarget.disabled)return
     const ticket=++serial
     pending=true
     let data
     try{data=await ipcRenderer.invoke('note-clipboard')}catch{data={error:'无法读取，请用 Ctrl + V 粘贴'}}
     if(ticket!==serial)return
     pending=false
     if(!dialog.open||!document.hasFocus())return
     dialog.dispatchEvent(new CustomEvent('note-clip',{detail:JSON.stringify({...data,link:id==='clipLink'})}))
   })
 }
})
const call=(op,data={})=>ipcRenderer.invoke('pane',{op,...data})
contextBridge.exposeInMainWorld('pane',{
 history:(op,id)=>ipcRenderer.invoke('clip-history',op,id),
 historyChanged:fn=>ipcRenderer.on('history-changed',()=>fn()),
 copyProgress:fn=>ipcRenderer.on('copy-progress',(_,v)=>fn(v)),
 stopCopy:id=>ipcRenderer.send('stop-copy',id),
 web:(op,value)=>ipcRenderer.invoke('web-bookmarks',op,value),
 webChanged:fn=>ipcRenderer.on('web-changed',(_,rows)=>fn(rows)),
 openControl:route=>ipcRenderer.send('control-open',route==='previous'?'previous':null),
 controlJob:fn=>ipcRenderer.on('control-job',(_,id,op,value)=>fn(id,op,value)),
 controlReply:(id,result)=>ipcRenderer.send('control-reply',id,result),
 inbox:(op,value)=>ipcRenderer.invoke('inbox',op,value),
 inboxChanged:fn=>ipcRenderer.on('inbox-changed',(_,s)=>fn(s)),
 agent:(action,value,token)=>ipcRenderer.invoke('agent',action,value,token),
 agentItem:fn=>ipcRenderer.on('agent-item',(_,token,item)=>fn(token,item)),
 quota:action=>ipcRenderer.invoke('quota',action),
 welcome:fn=>ipcRenderer.once('welcome',()=>fn()),
 finishGuide:(status,names)=>ipcRenderer.invoke('finish-guide',status,names),
 commitScan:(token,ids,groupId)=>call('commitScan',{token,ids,groupId}),
 cancelScan:token=>call('cancelScan',{token}),
 recent:fn=>ipcRenderer.on('recent-use',(_,entry)=>fn(entry)),
 pauseIndex:paused=>call('pauseIndex',{paused}),indexProgress:()=>call('indexProgress'),
 buildIndex:()=>call('buildIndex'),clearIndex:()=>call('clearIndex'),
 searchNotes:text=>call('searchNotes',{text}),cancelNotes:()=>call('cancelNotes'),openNote:noteId=>call('openNote',{noteId}),
 pickVault:()=>call('pickVault'),refreshVault:()=>call('refreshVault'),
 captureNote:(text,noteId)=>call('captureNote',{text,noteId}),
 scene:(groupId,ids,target,expected)=>call('scene',{groupId,ids,target,expected}),
 saveGroup:(groupId,title,ids)=>call('saveGroup',{groupId,title,ids}),
 dropGroup:groupId=>call('dropGroup',{groupId}),
 move:(id,target,after)=>call('moveApp',{ids:[id,target],after}),
 changeIcon:id=>ipcRenderer.invoke('changeIcon',id),
 icon:id=>ipcRenderer.invoke('appIcon',id),
 receiveReferences:()=>call('receiveReferences'),
 incoming:fn=>ipcRenderer.on('receive-references',()=>fn()),
 shakeFiles:fn=>ipcRenderer.on('shake-files',()=>fn()),
 fileShortcut:fn=>ipcRenderer.on('pick-references',()=>fn()),
 pickReferences:()=>call('pick',{references:true}),
 focusSearch:fn=>ipcRenderer.on('focus-search',()=>fn()),
 catalog:kind=>call('catalog',{kind}),renameEntry:(id,title)=>call('renameEntry',{ids:[id],title}),
 auditApps:()=>call('auditApps'),desktop:(groupId=0)=>call('desktop',{groupId}),folder:(groupId=0)=>call('folder',{groupId}),quit:()=>call('quitPane'),
 list:(mode='glass')=>call('list',{mode}),
 apply:(raw,currentDock)=>call('apply',{raw,currentDock}),preview:raw=>call('preview',{raw}),
 restore:currentDock=>call('restore',{currentDock}),export:raw=>call('export',{raw}),
 resolve:(token,choice)=>call('resolve',{token,choice}),pin:()=>call('pin'),pick:(groupId=0,appDrop=false,appsOnly=false)=>call('pick',{groupId,appDrop,appsOnly}),
 unpin:target=>call('unpin',{target}),
 verifyPair:(id,token)=>call('verifyPair',{ids:[id],token}),
 access:(id,op)=>call(op,{ids:[id]}),
 open:target=>call('open',{target}),
 renew:id=>call('renew',{ids:[id]}),remove:ids=>call('remove',{ids}),review:ids=>call('review',{ids}),
 relocate:(id,target,undo=false)=>call(undo?'undoFile':'moveFile',{ids:[id],target}),
 send:(ids,target)=>call('send',{ids,target,interactive:true}),
 drop:(files,target,groupId=0,appDrop=false)=>call('drop',{groupId,appDrop,interactive:true,paths:files.map(file=>webUtils.getPathForFile(file)).filter(Boolean),target}),
 fold:(value,automatic=false)=>ipcRenderer.send('fold',value,automatic),
 sidebar:(action,options)=>ipcRenderer.send('sidebar',action,options),
 float:(action,key,atCursor=false)=>ipcRenderer.invoke('float',action,key,atCursor),
 floatsChanged:fn=>ipcRenderer.on('floats-changed',(_,keys)=>fn(keys)),
 autoFold:fn=>ipcRenderer.on('auto-fold',(_,small)=>fn(small)),
 sidebarError:fn=>ipcRenderer.on('sidebar-error',()=>fn()),
 appearance:(open,auto,delay)=>ipcRenderer.send('appearance',open,auto,delay),
 dockReflow:fn=>ipcRenderer.on('dock-reflow',()=>fn()),
 sleep:fn=>ipcRenderer.on('sleep',(_,value)=>fn(value)),
 dock:(value,route)=>ipcRenderer.send('dock',value,route),
 barVisible:fn=>ipcRenderer.on('bar-visible',(_,v)=>fn(v)),
 peerState:fn=>ipcRenderer.on('peer-state',(_,v)=>fn(v)),
 paneRoute:fn=>ipcRenderer.on('pane-route',(_,v)=>fn(v)),
 holdNotice:shelf=>ipcRenderer.send('dock-notice',shelf),
 dockRegion:value=>ipcRenderer.send('dock-region',value),
 layout:fn=>ipcRenderer.on('layout',(_,folded,shortcut,bar,placement)=>fn(folded,shortcut,bar,placement))
})
