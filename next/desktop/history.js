'use strict'
;(()=>{
 const el=id=>document.getElementById('clip'+id)
 if(location.hash){el('Open').hidden=true;return}
 const box=el('Box'),api=window.pane
 const batch=40
 let limit=batch
 let dirty=false,rows=[],status='off',revision=0
 const hint=msg=>{el('Hint').textContent=msg}
 const visible=new IntersectionObserver(entries=>{
   for(const {target:img,isIntersecting} of entries){
     if(!isIntersecting||!box.open||!img.isConnected)continue
     visible.unobserve(img)
     const id=Number(img.dataset.clip)
     api.history('previewImage',id).then(result=>{
       if(box.open&&img.isConnected&&result.id===id)img.src='data:image/png;base64,'+result.text
     }).catch(()=>{if(img.isConnected)img.alt='图片暂不可用'})
   }
 },{root:box})
 function draw(){
   visible.disconnect()
   const stars=rows.filter(r=>r.star)
   const notices=[]
   if(stars.filter(r=>r.kind==='image').length>=16)notices.push('16 张图片均已收藏，新图片不会记录。取消一张图片收藏可腾出位置。')
   if(stars.length>=100)notices.push('收藏已满 100 条，请先取消部分收藏。')
   el('Capacity').hidden=!notices.length
   el('Capacity').textContent=notices.join(' ')
   const query=el('Query').value.trim().toLowerCase()
   const area=el('Rows')
   area.replaceChildren()
   let matches=0
   for(const r of rows){
     const type=r.unreadable?'无法解密':r.kind==='image'?'图片':r.kind==='files'?'文件':/^https?:\/\//i.test(r.text)?'网址':'文字'
     if(!type.includes(query)&&(r.kind==='image'||!r.text.toLowerCase().includes(query)))continue
     if(++matches>limit)continue
     const card=document.createElement('article')
     const line=document.createElement('div')
     line.className='line'
     const label=document.createElement('small')
     label.textContent=type+' · '+new Date(r.t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
     line.append(label)
     function action(title,op){
       const button=document.createElement('button')
       button.textContent=title
       button.onclick=()=>run(op,r.id)
       line.append(button)
     }
     action(r.star?'取消收藏':'收藏','star')
     if(!r.star&&stars.length>=100)line.lastElementChild.disabled=true
     if(!r.unreadable)action(r.kind==='files'?'复制路径':'复制','copy')
     action('删除','delete')
     const text=document.createElement('div')
     if(r.unreadable)text.textContent='此条暂时无法解密，可稍后重试。'
     else if(r.kind==='image'){
       const img=document.createElement('img')
       img.alt='剪贴板图片'
       img.dataset.clip=r.id
       visible.observe(img)
       text.append(img)
     }else text.textContent=r.text
     card.append(text,line)
     area.append(card)
   }
   el('More').hidden=matches<=limit
   el('More').textContent='显示更多 · 已显示 '+Math.min(limit,matches)+' / '+matches
   if(!area.childElementCount)area.textContent=query?'没有匹配项':'暂无历史'
   el('Clear').disabled=!rows.some(r=>!r.star)
   el('Erase').disabled=!rows.length
 }
 async function run(op='list',id){
   const key=++revision
   try{
     const data=await api.history(op,id)
     if(!box.open||revision!==key)return
     if(op==='star'&&data.confirmDrop===id){
       if(confirm('这条收藏已满 7 天，取消收藏将立即删除记录。确定删除？'))return run('dropExpired',id)
       hint('已保留收藏')
       return
     }
     if(!dirty)el('Exclude').value=data.excluded.map(n=>n+'.exe').join('\n')
     el('Retry').hidden=true
     el('Toggle').disabled=false
     rows=data.rows;status=data.status
     el('Status').textContent={on:'记录中',starting:'正在启动',off:'已关闭',paused:'已暂停',error:'记录失败'}[status]
     el('Toggle').textContent={on:'暂停',starting:'暂停',off:'开启',paused:'继续',error:'重试'}[status]
     el('Off').hidden=status==='off'
     hint(op==='copy'?'已复制':status==='error'?'请检查本地存储或监听程序':'')
     draw()
   }catch{
     if(key!==revision||!box.open)return
     rows=[]
     draw()
     el('Rows').replaceChildren()
     el('Status').textContent='记录状态未知'
     el('Toggle').disabled=true
     el('Off').hidden=el('Retry').hidden=false
     hint('操作失败，已隐藏旧内容。请重新读取或关闭记录。')
   }
 }
 el('Retry').onclick=()=>run()
 el('Open').onclick=()=>{
   document.getElementById('moreActions').hidePopover()
   el('Status').textContent='正在读取'
   el('Toggle').disabled=true
   el('Retry').hidden=true
   box.showModal()
   run()
 }
 el('Exclude').oninput=()=>{dirty=true;el('Saved').textContent='尚未保存'}
 el('Save').onclick=async()=>{
   const value=el('Exclude').value
   el('Save').disabled=true
   try{
     await api.history('exclude',value)
     if(!box.open||value!==el('Exclude').value)return
     dirty=false
     el('Saved').textContent='已保存'
     await run()
   }catch{el('Saved').textContent='保存失败，请检查名称和数量'}
   finally{el('Save').disabled=false}
 }
 el('Query').oninput=()=>{limit=batch;draw()}
 el('More').onclick=()=>{
   const index=limit
   limit+=batch
   draw()
   el('Rows').children[index]?.querySelector('button')?.focus()
 }
 el('Close').onclick=()=>box.close()
 el('Toggle').onclick=()=>run(['on','starting'].includes(status)?'paused':'on')
 el('Off').onclick=()=>run('off')
 el('Clear').onclick=()=>{if(confirm('清空所有未收藏记录？'))run('clear')}
 el('Erase').onclick=()=>{if(confirm('清空包括收藏在内的所有历史？无法撤销。'))run('erase')}
 box.onclose=()=>{el('Capacity').hidden=true;el('Capacity').textContent='';limit=batch;el('More').hidden=true;visible.disconnect();revision++;dirty=false;el('Exclude').value='';el('Saved').textContent='';el('Policy').open=false;rows=[];el('Rows').replaceChildren();el('Query').value='';hint('')}
 api.historyChanged(()=>{if(box.open)run()})
 setInterval(()=>{if(box.open)run()},60000)
})()
