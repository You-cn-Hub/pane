'use strict'
;(()=>{
 if(isDock)return
 const pages={apps:['软件','floatApps'],files:['文件','floatFiles'],inbox:['消息','floatInbox']}
 const pageButtons=[...$('sections').children]
 let floating=new Set()
 const title=$('paneTitle')
 function remember(keys){
   if(!Array.isArray(keys))return
   floating=new Set(keys)
   $('mergeAll').disabled=!floating.size
   $('mergeAll').textContent=floating.size?'全部收回主窗（'+floating.size+'）':'全部收回主窗'
   for(const [key,[label,id]] of Object.entries(pages)){
     const button=$(id),active=floating.has(key)
     button.textContent=label
     button.setAttribute('aria-pressed',String(active))
     button.append(element('span',active?'唤回':'独立打开'))
   }
 }
 async function change(action,key,atCursor=false){
   try{
     const keys=await api.float(action,key,atCursor)
     remember(keys)
   }catch(e){
     const message=e.message.split('Error: ').pop()
     if($('inbox').open)$('inboxHealth').textContent=message
     else note(message)
   }
 }
 const groupKey=()=>groupFilter>0?'apps:'+groupFilter:'apps'
 function openWindow(key){
   return change('open',key)
 }
 window.updateWorkspace=()=>{
   const messages=$('inbox').open
   $('workspace').hidden=messages
   $('addMenu').hidden=messages
   $('addMenu').disabled=busy
   $('moreMenu').disabled=busy
   $('reload').hidden=messages
   $('auditApps').hidden=messages||!applications
   const key=messages?'inbox':applications?'apps':'files'
   for(const btn of pageButtons)btn.setAttribute('aria-pressed',String(btn.dataset.floatKey===key))
 }
 for(const menu of document.querySelectorAll('.flyout')){
   menu.addEventListener('click',e=>{
     if(e.target.closest('button')&&menu.matches(':popover-open'))menu.hidePopover()
   },true)
 }
 $('addPin').onclick=()=>$('pin').click()
 if(floatKey){
   const label=pages[floatKey.split(':')[0]][0]
   if(!floatGroup)title.textContent=label
   document.title='Pane · '+label
   $('movePanel').title='按住拖动独立窗口'
   $('moreMenu').hidden=$('fold').hidden=$('actions').hidden=true
   $('floatClose').hidden=false
   $('floatClose').before($('addMenu'))
   $('floatClose').onclick=()=>change('close',floatKey)
   $('manageGroup').hidden=true
   $('newGroup').hidden=true
   document.addEventListener('keydown',e=>{
     if(e.ctrlKey&&e.key.toLowerCase()==='f'&&!document.querySelector('dialog:modal')){
       e.preventDefault()
       const field=floatKey==='inbox'?$('inboxQuery'):$('search')
       field.focus();field.select()
     }
   })
 }else{
   for(const [key,[,id]] of Object.entries(pages))$(id).onclick=()=>openWindow(key)
   $('floatGroup').onclick=()=>openWindow(groupKey())
   $('groupTools').addEventListener('beforetoggle',()=>{
     $('floatGroup').textContent=floating.has(groupKey())?'唤回分组窗口':'分组独立显示'
   })
   $('mergeAll').onclick=()=>change('merge')
   $('settings').setAttribute('aria-keyshortcuts','Control+k')
   api.floatsChanged?.(remember)
   if(api.float)change('list')
   // A real pointer drag beyond the frame detaches a tab. Short clicks stay local.
   function detachable(button,key){
     let drag=null,skipClick=false
     button.addEventListener('pointerdown',e=>{
       if(!e.isPrimary||e.button!==0||busy)return
       drag={id:e.pointerId,x:e.clientX,y:e.clientY}
       skipClick=false
       button.setPointerCapture(e.pointerId)
     })
     const outside=e=>e.clientX<0||e.clientY<0||e.clientX>=innerWidth||e.clientY>=innerHeight
     button.addEventListener('pointermove',e=>{
       if(drag?.id!==e.pointerId||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<8)return
       skipClick=true
       button.classList.toggle('leaving',outside(e))
       title.textContent=outside(e)?'松开独立显示':'拖到窗外'
     })
     function end(e){
       if(drag?.id!==e.pointerId)return
       drag=null
       title.textContent='Pane'
       button.classList.remove('leaving')
       if(skipClick&&e.type==='pointerup'&&outside(e))change('open',key(),true)
     }
     for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,end)
     button.addEventListener('click',e=>{
       if(!skipClick||!e.detail)return
       e.preventDefault();e.stopImmediatePropagation();skipClick=false
     },true)
   }
   for(const btn of pageButtons)detachable(btn,()=>btn.dataset.floatKey)
   detachable($('manageGroup'),groupKey)
   $('manageGroup').title='点开管理，拖出可独立显示当前分组'
 }
 window.updateWorkspace()
})()
