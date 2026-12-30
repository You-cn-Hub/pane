'use strict'
;(()=>{
 if(!api.web||floatKey&&floatKey!=='files')return
 const box=$('webBox'),url=$('webUrl'),title=$('webTitle'),status=$('webStatus'),list=$('webList')
 let entries=[],pending=false
 function render(rows){
   entries=rows
   if(isDock){window.refreshWebHits?.();return}
   const q=$('webQuery').value.trim().toLowerCase()
   list.replaceChildren()
   for(const row of rows){
     if(![row.url,row.title,paneSearch.initials(row.title)].some(s=>s.toLowerCase().includes(q)))continue
     const line=element('div',undefined,'line')
     const open=button(row.title,row.url,()=>perform('open',row.id))
     open.append(element('small',row.url))
     line.append(open,button('移除','移除此收藏',()=>perform('remove',row.id)))
     list.append(line)
   }
   if(!list.children.length)list.textContent=q?'没有匹配的网页':'暂无网页收藏'
 }
 async function perform(op,value){
   if(pending)return
   pending=true
   try{
     const result=await api.web(op,value)
     if(result.error){status.textContent=result.error;return}
     if(result.canceled)return
     if(op==='add'){url.value=title.value=$('webQuery').value='';status.textContent='已添加到本机收藏'}
     if(op==='remove')status.textContent='已移除'
     render(result.rows)
   }catch{status.textContent='操作未完成，请重试'}
   finally{pending=false}
 }
 window.webEntries=()=>entries
 api.webChanged(render)
 if(isDock){perform('list');return}
 $('webManage').onclick=()=>{
   if(busy)return
   status.textContent=''
   box.showModal()
   url.focus()
   perform('list')
 }
 $('webSave').onclick=()=>perform('add',{url:url.value.trim(),title:title.value})
 $('webQuery').oninput=()=>render(entries)
 $('webClose').onclick=()=>box.close()
 box.onclose=()=>{url.value=title.value=$('webQuery').value=''}
})()
