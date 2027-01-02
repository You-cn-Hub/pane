'use strict'
;(()=>{
 const box=$('inbox'),clock=$('clock'),open=$('openInbox'),query=$('inboxQuery'),form=$('bindMail')
 const list=$('feedRows'),tabs=$('inboxTabs'),settings=$('inboxSources'),mark=$('markVisible')
 const inline=!isDock
 if(inline){
   $('workspace').after(box)
   box.classList.add('inlineInbox')
   $('closeInbox').hidden=true
 }else{
   $('closeInbox').textContent='×'
   $('closeInbox').setAttribute('aria-label','关闭信息中心')
   $('closeInbox').title='关闭'
 }
 // Assemble the static controls once. All three windows keep the same IDs and tab order.
 const search=element('div',undefined,'inboxSearch'),empty=element('div',undefined,'emptyFeed')
 const emptyTitle=element('strong'),emptyText=$('emptyInbox'),setup=$('setupInbox')
 query.before(search);search.append(query)
 emptyText.before(empty);empty.append(emptyTitle,emptyText,setup)
 const page=$('sourcePage')
 let group
 for(const node of [...page.children]){
   if(node.tagName==='H3'){
     group=element('section',undefined,'sourceGroup')
     page.append(group)
   }
   group.append(node)
 }
 tabs.setAttribute('role','group')
 mark.title='仅在 Pane 中标记当前筛选结果为已读'
 $('inboxCount').setAttribute('role','status')
 let draftVersion=0
 form.addEventListener('input',event=>{
   draftVersion++
   if(event.target===$('mailUser')||event.target===$('mailHost'))$('mailPass').value=''
 })
 let data={items:[],accounts:[],windows:{}},ready=false,filter='all',sources=false,rows=[],pending='',notice=''
 function label(node,text){
   if(node.textContent!==text)node.textContent=text
 }
 const call=async(op,value)=>{
   if(pending)return false
   pending=op;notice=''
   box.setAttribute('aria-busy','true')
   renderStatus()
   try{
     const res=await api.inbox(op,value)
     if(res.failure){notice=res.failure;return false}
     data=res;return true
   }catch{notice='操作失败，请稍后重试';return false}
   finally{ready=true;pending='';box.removeAttribute('aria-busy');render()}
 }
 const shortTime=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit'})
 const fullTime=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
 function status(s){
   return s.error||(s.loading?'同步中…':s.updated?'更新于 '+shortTime.format(s.updated):'等待同步')
 }
 function renderStatus(){
   const feeds=[...(data.local?[data.windows]:[]),...data.accounts]
   const errors=feeds.filter(f=>f.error).length
   const warning=data.locked?'无法读取通知设置，原文件已保留。请检查旧版配置或 Windows 账户。':errors?errors+' 个来源同步异常，请查看来源':''
   const hint=pending==='open'?'正在打开来源…':pending==='bind'?'正在验证邮箱…':pending==='local'?'正在更新通知来源…':
     feeds.some(f=>f.loading)?'正在同步…':sources?'消息内容仅在本次运行中保留':feeds.length?'已读标记仅在 Pane 生效':''
   label($('inboxHealth'),notice||warning||hint)
   $('inboxHealth').classList.toggle('warn',!!(notice?notice!=='绑定成功':warning))
   $('syncInbox').disabled=!feeds.length
   $('mailBind').disabled=$('listenWindows').disabled=!!data.locked||pending==='bind'||pending==='local'
   // Keep focus on this control when marking the last unread item.
   const canMark=!data.locked&&rows.some(r=>!r.read)
   mark.setAttribute('aria-disabled',String(!canMark))
   mark.tabIndex=canMark?0:-1
 }
 // Preserve scroll anchoring and keyboard focus across duplicate snapshots and reordering.
 function reconcile(container,records,create,update,fallback){
   const old=[...container.children]
   const active=document.activeElement
   const index=old.findIndex(el=>el.contains(active))
   const nodes=new Map(old.map(el=>[el.dataset.key,el]))
   const next=records.map((record,i)=>{
     const key=String(record.id??i)
     const node=nodes.get(key)||create(record)
     nodes.delete(key)
     if(node.dataset.key!==key)node.dataset.key=key
     update(node,record)
     return node
   })
   for(const node of nodes.values())node.remove()
   let before=container.firstElementChild
   for(const node of next){
     if(node!==before){
       if(node.parentNode===container&&container.moveBefore)container.moveBefore(node,before)
       else container.insertBefore(node,before)
     }
     before=node.nextElementSibling
   }
   if(index!==-1&&document.activeElement!==active){
     const row=next[Math.min(index,next.length-1)]
     const target=active.isConnected?active:row?.querySelector('button')||row||fallback
     target.focus({preventScroll:true})
   }
 }
 $('notificationSettings').onclick=()=>call('notificationSettings')
 $('resetSources').onclick=()=>call('resetSources')
 function renderSources(){
   const available=data.sources||[]
   reconcile($('winSources'),available,source=>{
     const row=element('label'),input=element('input')
     input.type='checkbox'
     input.onchange=async()=>{
       if(pending||!await call('source',{id:source.id,enabled:input.checked}))renderSources()
     }
     row.append(element('span'),input)
     return row
   },(row,s)=>{
     label(row.firstElementChild,s.name)
     row.lastElementChild.checked=s.enabled
     row.lastElementChild.disabled=!!data.locked||!!pending
   },$('listenWindows'))
   $('resetSources').hidden=!data.excluded
   $('resetSources').disabled=!!data.locked
   $('winSources').hidden=!data.local
   if(pending!=='local')$('listenWindows').checked=!!data.local
   label($('winHealth'),data.local?status(data.windows):'已关闭')
   reconcile($('boundAccounts'),data.accounts,a=>{
     const line=element('div',undefined,'line'),account=element('div'),remove=element('button','解绑')
     account.append(element('b'),element('small'))
     remove.onclick=()=>call('remove',a.id)
     line.append(account,remove)
     return line
   },(line,a)=>{
     label(line.querySelector('b'),a.email)
     label(line.querySelector('small'),status(a))
     line.firstElementChild.title=a.host
     const remove=line.lastElementChild
     remove.disabled=!!data.locked
     remove.setAttribute('aria-label','解绑 '+a.email)
   },$('mailUser'))
 }
 function createCard(){
   const card=element('button'),head=element('div',undefined,'line')
   head.append(element('b'),element('time'))
   card.append(head,element('strong'),element('span'),element('small'))
   return card
 }
 function renderFeed(){
   const term=query.value.trim().toLowerCase()
   const accounts=new Map(data.accounts.map(a=>[a.id,a.email]))
   rows=data.items.filter(i=>(filter==='all'||i.kind===filter||filter==='new'&&!i.read)&&
     (!term||[i.title,i.detail,i.source,accounts.get(i.origin)].some(t=>t?.toLowerCase().includes(term))))
   for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.feed===filter))
   label($('inboxCount'),rows.length+' 条 · '+rows.filter(i=>!i.read).length+' 未读')
   const today=new Date().toDateString()
   reconcile(list,rows,createCard,(card,r)=>{
     const [head,title,body,address]=card.children
     const time=head.lastElementChild,date=new Date(r.time)
     card.classList.toggle('unread',!r.read)
     card.classList.toggle('mail',r.kind==='mail')
     label(head.firstElementChild,r.source)
     label(time,!Number.isFinite(date.getTime())?'':date.toDateString()===today?shortTime.format(date):fullTime.format(date))
     label(title,r.title)
     label(body,r.detail||'');body.hidden=!r.detail
     label(address,accounts.get(r.origin)||'');address.hidden=!address.textContent
     card.title=(r.kind==='mail'?'打开邮箱网页':'打开来源应用')+(r.read?' · 已读':' · 成功后仅在 Pane 标为已读')
     card.setAttribute('aria-disabled',String(!!data.locked))
     card.onclick=data.locked?null:()=>call('open',r.id)
   },query)
   const connected=!!(data.local||data.accounts.length)
   empty.hidden=!ready||!!rows.length
   emptyText.hidden=empty.hidden
   setup.hidden=connected||empty.hidden
   if(!empty.hidden){
     label(emptyTitle,!connected?'接收应用通知和邮件':term?'没有匹配的消息':filter==='new'?'没有未读消息':'暂时没有消息')
     label(emptyText,!connected?'选择 Windows 通知或绑定邮箱，消息会汇集到这里。':
       term?'换个关键词，或切换到「全部」。':filter==='new'?'新消息到达后会显示在这里。':'同步后，新的消息会显示在这里。')
   }
 }
 function docked(){return box.open&&box.classList.contains('fromDock')}
 function anchor(animate=false){
   if(!docked())return
   window.panePopup.place(box,clock,{side:'above',edge:$('deck'),animate})
   window.refreshDockRegion()
 }
 function render(animate=false){
   const unread=data.items.filter(i=>!i.read).length
   for(const el of [clock,open]){
     const badge=unread?String(Math.min(unread,99)):''
     if(el.dataset.unread!==badge)el.dataset.unread=badge
     const name='信息中心 · '+unread+' 条未读'+(el===open?' · 拖出独立显示':'')
     if(el===open&&el.title!==name)el.title=name
     if(el.getAttribute('aria-label')!==name)el.setAttribute('aria-label',name)
   }
   if(!box.open)return
   label($('inboxTitle'),sources?'通知来源':inline?'收件箱':'信息中心')
   label(settings,sources?'返回':'来源')
   $('inboxFeed').hidden=sources
   page.hidden=!sources
   if(sources)renderSources()
   else renderFeed()
   renderStatus()
   anchor(animate)
 }
 function show(pageOpen=false){
   const opening=!box.open
   sources=pageOpen;notice=''
   if(opening){
     // The previous dialog close event may still be queued.
     draftVersion++
     form.reset()
     query.value=''
     filter='all'
     query.autofocus=!sources&&floatKey!=='inbox'
     box.show()
     if(floatKey==='inbox'&&document.activeElement===$('syncInbox'))$('syncInbox').blur()
   }
   if(inline)window.updateWorkspace?.()
   render(opening)
 }
 open.onclick=()=>show()
 if(floatKey==='inbox'){
   const manage=()=>api.dock(false,{inbox:true})
   settings.onclick=manage
   setup.onclick=manage
   show()
 }else{
   setup.onclick=()=>{show(true);settings.focus({preventScroll:true})}
   settings.onclick=()=>{$('mailPass').value='';show(!sources)}
 }
 $('sourceSettings').onclick=()=>show(true)
 $('closeInbox').onclick=()=>box.close()
 box.onclose=()=>{
   if(box.open)return
   dismiss();window.updateWorkspace?.()
   form.reset();query.value='';filter='all';rows=[]
   page.hidden=true;$('inboxFeed').hidden=false
   list.replaceChildren();$('boundAccounts').replaceChildren()
 }
 $('syncInbox').onclick=()=>call('refresh')
 mark.onclick=()=>{
   if(mark.getAttribute('aria-disabled')==='false')call('read',rows.filter(i=>!i.read).map(i=>i.id))
 }
 $('listenWindows').onchange=e=>{
   if(pending){e.target.checked=!!data.local;return}
   call('local',e.target.checked)
 }
 for(const b of tabs.children)b.onclick=()=>{
   if(filter===b.dataset.feed)return
   filter=b.dataset.feed;render();list.scrollTop=0
 }
 query.oninput=()=>{render();list.scrollTop=0}
 const hosts={'qq.com':'imap.qq.com','163.com':'imap.163.com','126.com':'imap.126.com','gmail.com':'imap.gmail.com','icloud.com':'imap.mail.me.com'}
 $('mailUser').oninput=e=>{$('mailHost').value=hosts[e.target.value.trim().toLowerCase().split('@')[1]]||''}
 form.onsubmit=async e=>{
   e.preventDefault()
   if(pending)return
   const value={email:$('mailUser').value,host:$('mailHost').value,pass:$('mailPass').value}
   $('mailPass').value=''
   const submitted=draftVersion
   if(await call('bind',value)&&submitted===draftVersion&&box.open){
     form.reset()
     notice='绑定成功'
     renderStatus()
   }
 }
 function dismiss(){
   if(!box.classList.contains('fromDock'))return
   window.panePopup.clear(box)
   box.classList.remove('fromDock')
   clock.setAttribute('aria-expanded','false')
   if(!$('dock').hidden)api.appearance(false,window.dockPreferences().auto,2500)
   window.refreshDockRegion()
 }
 clock.setAttribute('aria-controls','inbox')
 clock.setAttribute('aria-expanded','false')
 clock.onclick=()=>{
   if(docked()){box.close();dismiss();return}
   if(busy||document.querySelector('dialog[open]'))return
   window.closeDockPopup()
   api.appearance('inbox',false)
   clock.setAttribute('aria-expanded','true')
   box.classList.add('fromDock')
   show()
 }
 clock.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();if(!e.repeat)clock.click()}}
 // panePopup already observes the deck, clock, dialog and viewport.
 api.dockReflow?.(()=>requestAnimationFrame(()=>anchor()))
 window.addEventListener('blur',()=>{if(docked())box.close()})
 document.addEventListener('pointerdown',e=>{
   if(docked()&&!clock.contains(e.target)&&!box.contains(e.target)){box.close();dismiss()}
 },true)
 document.addEventListener('keydown',e=>{
   if(docked()&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();box.close();dismiss();clock.focus()}
 },true)
 api.layout((folded,_,dock)=>{
   if((folded||dock||box.classList.contains('fromDock'))&&box.open)box.close()
 })
 api.inboxChanged(s=>{ready=true;data=s;render()})
 if(!floatKey||floatKey==='inbox')call('list')
})()
