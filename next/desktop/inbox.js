'use strict'
;(()=>{
 const box=$('inbox'),clock=$('clock'),open=$('openInbox'),query=$('inboxQuery'),form=$('bindMail')
 let data={items:[],accounts:[],windows:{}},filter='all',sources=false,rows=[],pending=false,notice=''
 const call=async(op,value)=>{
   if(pending&&op!=='list')return
   pending=true;notice='';renderStatus()
   try{
     const res=await api.inbox(op,value)
     if(res.failure){notice=res.failure;return false}
     data=res;return true
   }catch{notice='操作失败，请稍后重试';return false}
   finally{pending=false;render()}
 }
 function status(s){
   return s.error|| (s.loading?'同步中…':s.updated?'更新于 '+new Date(s.updated).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'等待同步')
 }
 function renderStatus(){
   const feeds=[...(data.local?[data.windows]:[]),...data.accounts]
   const errors=feeds.filter(f=>f.error)
   $('inboxHealth').textContent=notice||(data.locked?'无法解密本机绑定，请使用原 Windows 账户':pending?'处理中…':errors.length?errors.length+' 个来源同步异常，请查看来源':feeds.some(f=>f.loading)?'正在同步…':feeds.length?(sources?'消息内容仅在本次运行中保留':'已读标记仅在 Pane 生效'):'尚未连接来源')
   $('syncInbox').disabled=pending||!feeds.length
   $('mailBind').disabled=$('listenWindows').disabled=pending||data.locked
   $('markVisible').disabled=pending||!rows.some(r=>!r.read)
 }
 function render(){
   const unread=data.items.filter(i=>!i.read).length
   for(const el of [clock,open]){
     el.dataset.unread=unread?String(Math.min(unread,99)):''
     el.title='信息中心 · '+unread+' 条未读'
     el.setAttribute('aria-label',el.title)
   }
   if(!box.open)return
   $('markVisible').title='仅标记当前筛选出的消息'
   $('inboxSources').textContent=sources?'返回':'来源'
   $('inboxFeed').hidden=sources
   $('sourcePage').hidden=!sources
   $('listenWindows').checked=!!data.local
   $('winHealth').textContent=data.local?status(data.windows):'已关闭'
   $('boundAccounts').replaceChildren()
   for(const a of data.accounts){
     const line=element('div',undefined,'line'),label=element('div'),remove=element('button','解绑')
     label.append(element('b',a.email),element('small',status(a)))
     label.title=a.host
     remove.disabled=pending
     remove.onclick=()=>call('remove',a.id)
     line.append(label,remove);$('boundAccounts').append(line)
   }
   const term=query.value.trim().toLowerCase()
   const address=id=>data.accounts.find(a=>a.id===id)?.email||''
   rows=data.items.filter(i=>(filter==='all'||i.kind===filter||filter==='new'&&!i.read)&&
     [i.title,i.detail,i.source,address(i.origin)].some(t=>t.toLowerCase().includes(term)))
   for(const b of $('inboxTabs').children)b.setAttribute('aria-pressed',String(b.dataset.feed===filter))
   $('inboxCount').textContent=rows.length+' 条 · '+rows.filter(i=>!i.read).length+' 未读'
   const list=$('feedRows')
   list.replaceChildren()
   for(const r of rows){
     const card=element('button'),head=element('div',undefined,'line')
     head.append(element('b',(r.kind==='mail'?'邮件 · ':'')+r.source),element('time',new Date(r.time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})))
     card.classList.toggle('unread',!r.read)
     card.append(head,element('strong',r.title))
     if(r.detail)card.append(element('span',r.detail))
     if(r.kind==='mail')card.append(element('small',address(r.origin)))
     card.onclick=()=>{if(!r.read)call('read',[r.id])}
     list.append(card)
   }
   const connected=data.local||data.accounts.length
   $('emptyInbox').hidden=!!rows.length
   $('emptyInbox').textContent=!connected?'把 Windows 应用通知和邮箱未读提醒放在一起。选择要接收的来源后，消息会出现在这里。':term?'没有匹配的消息':'暂时没有消息'
   $('setupInbox').hidden=!!connected
   renderStatus()
 }
 function show(page=false){
   sources=page;notice=''
   if(!box.open)box.showModal()
   render()
 }
 open.onclick=()=>show()
 $('sourceSettings').onclick=()=>show(true)
 $('setupInbox').onclick=()=>show(true)
 $('inboxSources').onclick=()=>{$('mailPass').value='';show(!sources)}
 $('closeInbox').onclick=()=>box.close()
 box.onclose=()=>{form.reset();query.value='';filter='all';$('feedRows').replaceChildren();$('boundAccounts').replaceChildren()}
 $('syncInbox').onclick=()=>call('refresh')
 $('markVisible').onclick=()=>call('read',rows.map(i=>i.id))
 $('listenWindows').onchange=e=>call('local',e.target.checked)
 for(const b of $('inboxTabs').children)b.onclick=()=>{filter=b.dataset.feed;render();$('feedRows').scrollTop=0}
 query.oninput=render
 const hosts={'qq.com':'imap.qq.com','163.com':'imap.163.com','126.com':'imap.126.com','gmail.com':'imap.gmail.com','icloud.com':'imap.mail.me.com'}
 $('mailUser').oninput=e=>{$('mailHost').value=hosts[e.target.value.trim().toLowerCase().split('@')[1]]||''}
 form.onsubmit=async e=>{
   e.preventDefault()
   if(pending)return
   const value={email:$('mailUser').value,host:$('mailHost').value,pass:$('mailPass').value}
   $('mailPass').value=''
   if(await call('bind',value)){form.reset();notice='绑定成功';renderStatus()}
 }
 const docked=()=>box.open&&box.classList.contains('fromDock')
 function anchor(){
   if(!docked())return
   const r=clock.getBoundingClientRect(),deck=$('deck').getBoundingClientRect()
   const x=Math.min(innerWidth-box.offsetWidth-10,Math.max(10,r.right-box.offsetWidth+12))
   box.style.left=x+'px'
   box.style.bottom=(innerHeight-deck.top+12)+'px'
   box.style.maxHeight=Math.max(100,deck.top-24)+'px'
   window.refreshDockRegion()
 }
 function dismiss(){
   if(!box.classList.contains('fromDock'))return
   box.classList.remove('fromDock')
   box.style.left=box.style.bottom=box.style.maxHeight=''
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
   box.show();show();anchor()
   query.focus({preventScroll:true})
 }
 clock.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();clock.click()}}
 box.addEventListener('close',()=>{if(!box.open)dismiss()})
 window.addEventListener('resize',anchor)
 new ResizeObserver(anchor).observe($('deck'))
 api.dockReflow?.(()=>requestAnimationFrame(anchor))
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
 api.inboxChanged(s=>{data=s;render()})
 call('list')
})()
