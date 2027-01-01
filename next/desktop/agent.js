'use strict'
;(()=>{
 const box=$('agentBox'),log=$('agentLog'),text=$('agentText'),status=$('agentStatus')
 const trust=$('agentTrust'),send=$('agentSend'),stop=$('agentStop'),source=$('agentSource')
 const target=$('agentTarget'),rounds=$('agentRounds'),share=$('agentShare')
 const slots=['A','B'],cards={},replies=new Map()
 const url=k=>$(k==='A'?'agentUrl':'agentUrlB'),find=k=>$(k==='A'?'agentFind':'agentFindB')
 const card=k=>$(k==='A'?'agentCard':'agentCardB')
 let token=0,busy=false,serial=0,actionInFlight=''
 const registryKey='paneAgents.v1',saved=$('agentSaved'),bookNote=$('agentBookStatus')
 let approval=null,lastReport=null,cancelRequest=null
 function planKey(){
   return JSON.stringify([$('leader').value,...slots.map(k=>[cards[k]?.endpoint,$('task'+k).value])])
 }
 let book=[],record=null,repeat=null
 function history(){
   const out=$('dispatchRows'),count=$('reviewCount')
   count.textContent=''
   try{
     const rows=dispatchLog.read(localStorage)
     const now=Date.now(),only=$('reviewOnly').checked
     const pending=rows.filter(r=>dispatchLog.review(r,now))
     count.textContent='本机共 '+rows.length+' 条 · 待核对 '+pending.length+' 条'
     out.textContent=(only?pending:rows).map(r=>(dispatchLog.review(r,now)||'已记录')+' · '+new Date(r.time).toLocaleString()+' · '+r.first+' 先发 · '+r.route+'\nA '+r.A+' · B '+r.B).join('\n\n')||(only?'暂无待核对记录':'暂无记录')
   }catch{out.textContent='历史不可读，未覆盖原数据'}
 }
 $('reviewOnly').onchange=history
 $('dispatchHistory').ontoggle=()=>{if($('dispatchHistory').open)history()}
 $('eraseDispatch').onclick=()=>{
   if(busy||!confirm('删除本机全部派单记录（含筛选隐藏的记录）？不会取消远端任务。'))return
   try{localStorage.removeItem(dispatchLog.key);history();$('dispatchHint').textContent='已删除本机派单记录'}
   catch{$('dispatchHint').textContent='删除失败'}
 }
 function listBook(){
   try{book=paneEndpoint.profiles(JSON.parse(localStorage.getItem(registryKey)||'[]'))}
   catch{book=[];bookNote.textContent='名册不可用，未覆盖已有数据'}
   saved.replaceChildren(...book.map(p=>new Option(p.label+' · '+p.role+' · '+p.endpoint,p.endpoint)))
   if(!book.length)saved.add(new Option('尚未登记',''))
 }
 function writeBook(fn){
   try{
     const current=paneEndpoint.profiles(JSON.parse(localStorage.getItem(registryKey)||'[]'))
     localStorage.setItem(registryKey,JSON.stringify(paneEndpoint.profiles(fn(current))))
     listBook();changed()
     return true
   }catch(e){bookNote.textContent=e.message||'无法写入本机名册'}
 }
 for(const k of slots){
   $('saveAgent'+k).onclick=()=>{
     if(!cards[k]||busy)return
     const entry={label:$('agentLabel').value.trim(),role:$('agentRole').value.trim(),endpoint:cards[k].endpoint}
     if(writeBook(rows=>[...rows,entry])){
       saved.value=entry.endpoint
       $('agentLabel').value=$('agentRole').value=''
       bookNote.textContent='已登记。未保存授权、任务或回复。'
     }
   }
   $('useAgent'+k).onclick=()=>{
     if(cards[k]||busy||!saved.value)return
     url(k).value=saved.value
     bookNote.textContent='已填入 '+k+'，请手动发现并核对身份'
     changed()
   }
 }
 $('forgetAgent').onclick=()=>{
   const key=saved.value
   if(!busy&&key&&writeBook(rows=>rows.filter(p=>p.endpoint!==key)))bookNote.textContent='登记已移除。现有连接可用「断开并清空」结束。'
 }
 function controls(){
   $('agentCheck').textContent=paneEndpoint.report(url('A').value,url('B').value,cards.A,cards.B)
   const pair=!!(cards.A&&cards.B),selected=replies.get(source.value)
   const multi=Number(rounds.value)>1
   for(const k of slots){
     $('saveAgent'+k).disabled=busy||!cards[k]
     $('useAgent'+k).disabled=busy||!!cards[k]||!book.length
     url(k).disabled=busy||!!cards[k]
     find(k).disabled=busy||!!cards[k]||!url(k).value.trim()
   }
   $('forgetAgent').disabled=busy||!book.length
   for(const k of slots){
     const endpoint=cards[k]?.endpoint
     const role=book.find(p=>p.endpoint===endpoint)
     $('to'+k).textContent=[k,role?.label,role?.role,endpoint||'请先发现'].filter(Boolean).join(' · ')
     $('task'+k).disabled=busy
     $('checkTask'+k).hidden=!lastReport?.results?.some(r=>r.to===k&&r.task)
     $('checkTask'+k).disabled=busy
   }
   const first=$('leader').value
   const order=first==='A'?slots:['B','A']
   $('dispatchPlan').textContent=order.map((k,i)=>
     (i+1)+' · '+$('to'+k).textContent+' · 正文 '+new TextEncoder().encode($('task'+k).value).length+' 字节'
   ).join('\n')+'\n最多派发 2 项 · UTF-8 字节数不代表用量。代理授权范围、剩余额度与费用未知。'
   $('eraseDispatch').disabled=$('logDispatch').disabled=busy
   $('leader').disabled=$('approveTasks').disabled=busy
   $('divideStop').hidden=!busy||actionInFlight!=='divide'
   $('repeatLine').hidden=!repeat
   $('repeatTasks').disabled=busy
   $('divideSend').disabled=busy||(!!repeat&&!$('repeatTasks').checked)||!pair||!$('approveTasks').checked||!$('taskA').value.trim()||!$('taskB').value.trim()
   source.disabled=busy||!pair
   target.disabled=busy||!!selected
   rounds.disabled=busy||!pair
   text.disabled=busy
   text.readOnly=!!selected
   trust.disabled=busy
   $('agentShareLine').hidden=!multi
   share.disabled=busy
   $('cancelChecked').hidden=busy||!cancelRequest
   stop.hidden=!busy||['checkTask','cancelChecked'].includes(actionInFlight)
   stop.textContent=actionInFlight==='discover'?'停止发现':'停止后续发送'
   $('agentReset').disabled=busy
   $('agentPreview').textContent=(selected?.source||'我')+' → '+target.value+' · '+(cards[target.value]?.endpoint||'请先发现接收方')+
     (multi||selected?'\n另一个端点 · '+cards[target.value==='A'?'B':'A']?.endpoint:'')+
     (multi?'\n随后双方交替发送，共最多 '+rounds.value+' 次（含首条）。代理可能收费。':'')
   send.disabled=busy||!cards[target.value]||!trust.checked||!text.value.trim()||
     (multi&&(!pair||!share.checked))
   send.textContent=multi?'开始交替发送':'发送'
 }
 const checkCard=()=>{
   const data=$('cardJson').value
   $('cardResult').textContent=data?'离线 · '+paneEndpoint.preview(url($('cardSlot').value).value,data):''
 }
 $('cardJson').oninput=$('cardSlot').onchange=checkCard
 function changed(){
   approval=null
   checkCard()
   $('repeatTasks').checked=$('approveTasks').checked=trust.checked=share.checked=false
   controls()
 }
 function reset(){
   $('cardJson').value='';$('cardCheck').open=false;$('cardSlot').value='A'
   repeat=null
   record=null
   $('reviewOnly').checked=false
   $('reviewCount').textContent=''
   $('dispatchHistory').open=$('logDispatch').checked=false
   $('dispatchHint').textContent=$('dispatchRows').textContent=''
   cancelRequest=null
   lastReport=null
   $('checkedTask').textContent=''
   $('division').open=false
   $('leader').value='A'
   $('taskA').value=$('taskB').value=$('divisionReport').textContent=''
   $('agentBook').open=false
   $('agentLabel').value=$('agentRole').value=bookNote.textContent=''
   token++
   if(cards.A||cards.B||busy)api.agent('disconnect',null,token).catch(()=>{})
   busy=false
   replies.clear()
   serial=0
   for(const k of slots){
     delete cards[k]
     card(k).hidden=true
     card(k).textContent=url(k).value=''
   }
   source.replaceChildren(new Option('我输入的内容',''))
   target.value='A';rounds.value='1'
   status.textContent=text.value=log.textContent=''
   changed()
 }
 function line(label,value){
   const row=element('div')
   row.append(element('b',label),document.createTextNode(value))
   log.append(row)
   while(log.childElementCount>200)log.firstChild.remove()
   log.scrollTop=log.scrollHeight
 }
 api.agentItem((id,item)=>{
   if(!box.open||id!==token||!busy)return
   if(record&&item.route&&['分工','分工结果'].includes(item.kind)){
     if(item.kind==='分工结果'){
       const entry=record.pending.find(r=>r.to===item.from)
       if(entry){entry.status=item.value;entry.reply=item.hasReply===true}
     }
     try{
       dispatchLog.save(localStorage,{route:item.route,results:record.pending},record.first,record.time)
       if($('dispatchHistory').open)history()
     }catch{$('dispatchHint').textContent='进度记录失败，不影响本次派单'}
   }
   if(item.route)$('divisionReport').textContent='派单 '+item.route+'\n第 '+item.round+' 项 · '+item.from+' → '+item.to+' · '+item.kind
   if(item.kind==='可选回复'){
     replies.set(item.id,{source:item.from,text:item.value})
     source.add(new Option(item.from+' 回复 '+(++serial)+' · '+item.value.slice(0,18),item.id))
     if(replies.size>12){
       replies.delete(replies.keys().next().value)
       source.remove(1)
     }
     return
   }
   if(item.kind==='发送'){
     const remaining=Number(rounds.value)-item.round
     status.textContent=$('agentPreview').textContent=item.from+' → '+item.to+' · 第 '+item.round+' / '+rounds.value+
       ' 次 · 后续最多剩余 '+remaining+' 次'
   }
   line('第 '+item.round+' 次 · '+item.from+' → '+item.to+' · '+item.kind,item.value)
 })
 async function run(action,value){
   cancelRequest=null
   const id=++token
   if(action!=='stop')actionInFlight=action
   busy=true
   changed()
   try{
     const result=await api.agent(action,value,id)
     if(!box.open||id!==token)return
     if(action==='divide'&&result.repeat){
       repeat=result.repeat
       status.textContent=$('dispatchHint').textContent=result.status
       return
     }
     if(action==='stop'&&actionInFlight==='divide'&&!result.route)$('divisionReport').textContent+='\n停止后续派单 · '+result.status
     if(action==='divide'||(action==='stop'&&result.route))$('divisionReport').textContent=[
       result.route?'派单 '+result.route:'',...(result.results||[]).map(r=>r.to+' · '+(r.task?'远端任务 '+r.task:'未返回任务编号')+' · '+r.status+(r.reply?'\n'+r.reply:'')),result.status
     ].filter(Boolean).join('\n\n')
     if(action==='checkTask'&&result.ticket)cancelRequest={...value,ticket:result.ticket}
     if(action==='checkTask'||action==='cancelChecked')$('checkedTask').textContent=value.target+' · '+new Date().toLocaleString()+' · '+result.status
     if(result.route&&result.results){
       lastReport=result
       $('checkedTask').textContent=''
     }
     if(record&&result.route&&result.results){
       try{
         dispatchLog.save(localStorage,result,record.first,record.time)
         history()
         $('dispatchHint').textContent='本次派单状态已保存在本机'
       }catch{$('dispatchHint').textContent='本机记录保存失败，未自动重发'}
     }
     if(result.card){
       const c=result.card,k=value.target
       cards[k]=c
       card(k).hidden=false
       card(k).textContent=[k+' · '+c.endpoint,'自述（未验证）· '+c.name+' '+c.version,c.description,
         'A2A 1.0 · JSON-RPC · SSE',c.policy,...c.skills].filter(Boolean).join('\n')
       if(!cards[target.value])target.value=k
     }
     status.textContent=(action==='stop'&&actionInFlight==='send'?'已停止后续发送 · ':'')+result.status
   }catch{
     if(id===token){
       status.textContent='连接中断，未确认任务结果'
       if(actionInFlight==='divide')$('divisionReport').textContent+='\n'+status.textContent
     }
   }finally{
     if(id===token){record=null;busy=false;rounds.value='1';changed()}
   }
 }
 $('cancelChecked').onclick=()=>{
   if(!cancelRequest||busy)return
   const {target,endpoint}=cancelRequest
   const task=lastReport.results.find(r=>r.to===target)?.task
   if(task&&confirm('向 '+target+' · '+endpoint+' 请求取消任务 '+task+'？如服务已重启请先重新核对。已产生的费用可能无法退回。'))
     run('cancelChecked',cancelRequest)
 }
 $('openAgent').onclick=()=>{

   listBook()
   box.showModal()
   controls()
   url('A').focus()
 }
 for(const k of slots){
   $('checkTask'+k).onclick=()=>{
     const endpoint=cards[k]?.endpoint,route=lastReport?.route
     if(!busy&&route&&endpoint&&confirm('向 '+k+' · '+endpoint+' 查询最近派单的任务状态？仅发送任务编号，不重发正文。费用未知。'))
       run('checkTask',{target:k,route,endpoint,confirmed:true})
   }
   url(k).oninput=changed
   find(k).onclick=()=>{
     if(find(k).disabled)return
     status.textContent='正在读取 '+k+' 的 Agent Card…'
     run('discover',{target:k,url:url(k).value.trim()})
   }
 }
 source.onchange=()=>{
   const r=replies.get(source.value)
   text.value=r?.text||''
   if(r)target.value=r.source==='A'?'B':'A'
   changed()
 }
 text.oninput=target.onchange=rounds.onchange=changed
 trust.onchange=share.onchange=controls
 send.onclick=()=>{
   if(send.disabled)return
   const selected=replies.get(source.value)
   const request={target:target.value,source:selected?.source||'我',replyId:source.value,text:text.value,
     rounds:Number(rounds.value),confirmed:trust.checked,share:share.checked,
     endpoints:{A:cards.A?.endpoint,B:cards.B?.endpoint}}

   text.value=''
   status.textContent='正在接收…'
   run('send',request)
   source.value=''
 }
 stop.onclick=()=>{
   if(!busy||stop.disabled)return
   stop.disabled=true
   status.textContent=actionInFlight==='discover'?'正在停止发现…':'正在停止后续发送，尚未确认远端取消…'
   run('stop',null).finally(()=>{stop.disabled=false})
 }
 $('taskA').oninput=$('taskB').oninput=$('leader').onchange=()=>{repeat=null;changed()}
 $('repeatTasks').onchange=controls
 $('approveTasks').onchange=()=>{approval=$('approveTasks').checked?planKey():null;controls()}
 $('divideStop').onclick=()=>stop.click()
 $('divideSend').onclick=()=>{
   if($('divideSend').disabled)return
   if(approval!==planKey()){
     repeat=null
     changed()
     status.textContent='计划已变化，未发送。请重新核对两项任务。'
     return
   }
   record=$('logDispatch').checked?{first:$('leader').value,time:Date.now(),pending:slots.map(to=>({to}))}:null
   $('logDispatch').checked=false
   $('dispatchHint').textContent=''
   const approvedRepeat=repeat
   repeat=null
   run('divide',{repeat:approvedRepeat,target:$('leader').value,confirmed:$('approveTasks').checked,
     endpoints:{A:cards.A.endpoint,B:cards.B.endpoint},tasks:{A:$('taskA').value,B:$('taskB').value}})
 }
 $('agentReset').onclick=reset
 $('agentClose').onclick=()=>box.close()
 box.onclose=reset
})()
