'use strict'
const api=window.pane,$=id=>document.getElementById(id)
const name=p=>p.split(/[\\/]/).filter(Boolean).pop()||p
const size=n=>{
 if(n<1024)return n+' 字节'
 const units=['KiB','MiB','GiB','TiB','PiB']
 let unit=0,value=n/1024
 while(value>=1023.95&&unit<units.length-1){value/=1024;unit++}
 return Number(value.toFixed(1))+' '+units[unit]
}
const labels={moved:'已移动',moving:'移动中断，请核对',returning:'撤销中断，请核对',done:'已复制',failed:'失败',sending:'中断待核对',ready:'待发送'}
const floatKey=new URLSearchParams(location.hash.slice(1)).get('float')||''
const floatGroup=Number(floatKey.split(':')[1])||0
const isDock=location.hash==='#dock'
if(isDock)document.querySelector('main').hidden=true
if(floatKey)document.body.dataset.float=floatKey
let state={rows:[],pins:[]},busy=false,target=localStorage.getItem('target')
let applications=floatKey?floatKey.startsWith('apps'):localStorage.getItem('section')!=='files'
function section(value){
 if(floatKey)return
 if($('inbox').open&&!isDock)$('inbox').close()
 applications=value
 if(!isDock)localStorage.setItem('section',value?'apps':'files')
 $('search').value=''
}
const iconCache=new Map()
function pruneIcons(apps){
 const live=new Set(apps.map(a=>a.id+'|'+a.exe))
 for(const key of iconCache.keys())if(!live.has(key))iconCache.delete(key)
}
async function changeAppIcon(a){
 if(busy)return
 busy=true
 try{
   if(await api.changeIcon(a.id)){
     iconCache.delete(a.id+'|'+a.exe)
     note('图标已更新')
   }
 }catch(err){note(err.message)}
 finally{busy=false;paint()}
}
function appIcon(a,existing=null){
 const tile=existing||element('span',a.name.slice(0,1).toUpperCase(),'appIcon')
 const key=a.id+'|'+a.exe
 let entry=iconCache.get(key)
 if(!entry||entry.retryAt<=Date.now()){
   entry={request:api.icon(a.id).catch(()=>null),retryAt:Infinity}
   iconCache.set(key,entry)
 }
 // Reuse decoded images synchronously during a repaint so the initial never flashes through.
 if(entry.loaded){
   const img=element('img')
   img.draggable=false;img.alt='';img.src=entry.loaded
   tile.replaceChildren(img);tile.classList.add('loaded')
   return tile
 }
 entry.request.then(src=>{
   if(iconCache.get(key)!==entry||!tile.isConnected)return
   const failed=()=>{
     if(iconCache.get(key)!==entry)return
     if(entry.retryAt===Infinity)entry.retryAt=Date.now()+5000
     if(existing||!tile.isConnected)return
     // Multiple views can display one app. Share the retry without retaining detached tiles.
     if(!entry.waiting){
       entry.waiting=new Set()
       setTimeout(()=>{
         if(iconCache.get(key)!==entry)return
         const waiting=entry.waiting
         delete entry.waiting
         iconCache.delete(key)
         for(const ref of waiting){
           const node=ref.deref()
           if(node?.isConnected&&node.getClientRects().length)appIcon(a,node)
         }
       },Math.max(0,entry.retryAt-Date.now()))
     }
     entry.waiting.add(new WeakRef(tile))
   }
   if(!src?.startsWith('data:image/png'))return failed()
   const img=element('img');img.draggable=false;img.alt=''
   img.onerror=failed
   img.onload=()=>{
     if(tile.isConnected&&iconCache.get(key)===entry){
       entry.loaded=src
       tile.replaceChildren(img);tile.classList.add('loaded')
     }
   }
   img.src=src
 })
 return tile
}
const selected=new Set()
let delay=160
const writable=r=>(r.state==='ready'||r.state==='failed')&&r.availability!=='已变化'&&r.availability!=='不可用'
const filtered=()=>state.rows.filter(r=>r.path.toLowerCase().includes($('search').value.trim().toLowerCase()))
const note=text=>$('msg').textContent=text
function element(tag,text,cls){
 const el=document.createElement(tag)
 if(text!==undefined)el.textContent=text
 if(cls)el.className=cls
 return el
}
function button(text,title,action){
 const el=element('button',text);el.title=title;el.onclick=action;return el
}
function info(title,subtitle,tip){
 const el=element('div',undefined,'info')
 el.append(element('b',title),element('small',subtitle));el.title=tip;return el
}
function shelfSelection(){
 const visible=filtered().filter(writable)
 const ids=[...selected]
 const hidden=ids.length-visible.filter(r=>selected.has(r.id)).length
 return {visible,ids,hidden}
}
function unfinished(){
 return target?state.rows.filter(r=>r.resumeTo===target&&writable(r)):[]
}
function sendSelection(){
 const {ids,hidden}=shelfSelection()
 const destination=target
 if(busy||!destination||!ids.length)return
 if(hidden&&!confirm('已选 '+ids.length+' 项，其中 '+hidden+' 项被搜索条件隐藏。\n全部复制到 '+destination+'？\n取消后可清空搜索并调整选择。'))return
 return run(()=>api.send(ids,destination),true)
}
function summary(){

 const rows=state.rows.filter(r=>selected.has(r.id))
 const retry=$('resumeBatch'),remaining=unfinished()
 retry.hidden=!remaining.length
 retry.disabled=busy
 retry.textContent='选未完成 '+remaining.length
 retry.title='只勾选上次投往当前目录且可重试的文件，清空搜索，不立即复制'
 const bytes=rows.reduce((n,r)=>n+r.bytes,0)
 const sources=new Map()
 for(const row of rows){
   const path=row.path.replaceAll('\\','/')
   const folder=path.slice(0,path.lastIndexOf('/')+1)
   sources.set(folder,(sources.get(folder)||0)+1)
 }
 $('count').textContent='已选 '+rows.length+'/'+state.rows.length+' 项 · '+size(bytes)+' · '+sources.size+' 个来源'
 $('count').title=rows.length?['已选合计 '+bytes+' 字节',...[...sources].map(([dir,n])=>n+' 项 · '+dir)].join('\n'):''
 $('send').disabled=busy||!target||!rows.length
 $('auditApps').disabled=busy
 $('hint').disabled=$('pick').disabled=busy;$('settings').disabled=busy
 $('send').textContent=busy?'正在处理…':!target?(state.pins?.length?'请重新选择目的地':'先固定目的地'):rows.length?'复制 '+rows.length+' 项到 '+name(target):'选择文件后复制'
 if(typeof transfer!=='undefined'&&transfer)paintTransfer()
 const {visible,hidden}=shelfSelection()
 if($('moveFile')){
   $('moveFile').hidden=busy||hidden>0||!target||rows.length!==1
   $('moveFile').disabled=busy
 }
 if(hidden)$('count').textContent+=' · 隐藏已选 '+hidden+' 项'
 $('all').disabled=!visible.length
 const clear=visible.length&&visible.every(r=>selected.has(r.id))
 $('all').textContent=$('search').value.trim()?(clear?'取消可见':'全选可见'):(clear?'取消全选':'全选')
}
let transfer=null
function paintTransfer(){
 const button=$('send')
 button.disabled=transfer.stopping
 button.textContent='复制 '+transfer.index+' / '+transfer.total+
   (transfer.stopping?' · 正在停止':' · 停止复制')
}
function sendOrStop(){
 if(!transfer)return sendSelection()
 if(transfer.stopping)return
 transfer.stopping=true
 paintTransfer()
 api.stopCopy(transfer.id)
}
let cursor=0,dragApp=null
function highlight(scroll=false){
 const nodes=[...$('items').querySelectorAll('.application')]
 cursor=Math.max(0,Math.min(cursor,nodes.length-1))
 nodes.forEach((n,i)=>n.classList.toggle('chosen',i===cursor&&document.activeElement===$('search')))
 if(scroll)nodes[cursor]?.scrollIntoView({block:'nearest'})
}
function sortable(row,b,a){
 row.dataset.appId=String(a.id)
 row.dataset.group=String(a.favorite)
 b.classList.add('sortable')
 b.ondragstart=e=>e.preventDefault()
 let gesture=null,suppress=false
 const clear=()=>document.querySelectorAll('.before,.after').forEach(n=>n.classList.remove('before','after'))
 b.onpointerdown=e=>{
   if(busy||e.button!==0||!e.isPrimary)return
   suppress=false
   gesture={x:e.clientX,y:e.clientY,id:e.pointerId}
   b.setPointerCapture(e.pointerId)
 }
 b.addEventListener('click',e=>{
   if(suppress&&e.detail){e.stopImmediatePropagation();e.preventDefault();suppress=false}
 },true)
 function destination(e){
   const r=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-app-id]')
   if(!r||r===row||r.dataset.group!==row.dataset.group)return null
   const box=r.getBoundingClientRect()
   return {row:r,after:e.clientY>box.top+box.height/2}
 }
 b.onpointermove=e=>{
   if(!gesture||gesture.id!==e.pointerId)return
   if(!dragApp&&Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<5)return
   suppress=true;dragApp=a
   row.classList.add('dragging')
   const basket=$('basket'),rect=basket.getBoundingClientRect()
   if(e.clientY<rect.top+15)basket.scrollTop-=10
   if(e.clientY>rect.bottom-15)basket.scrollTop+=10
   clear()
   const dest=destination(e)
   if(dest)dest.row.classList.add(dest.after?'after':'before')
   note('在同一组内拖动排序，松开保存')
 }
 function finish(e){
   if(!gesture)return
   const dest=e.type==='pointerup'&&dragApp&&destination(e)
   gesture=null;dragApp=null;clear();row.classList.remove('dragging')
   if(dest)run(()=>api.move(a.id,Number(dest.row.dataset.appId),dest.after))
   else if(suppress)note('顺序未变')
 }
 b.onpointerup=b.onpointercancel=b.onlostpointercapture=finish
}
let groupFilter=floatKey?floatGroup:Number(localStorage.getItem('paneGroup'))||0,editingGroup=0
const chosenMembers=new Set()
function groupView(){
 const filters=paneGroups.filters(state.apps,state.groups)
 const current=filters.find(g=>g.id===groupFilter)||filters[0]
 $('category').replaceChildren(...filters.map(g=>new Option(g.name+' · '+g.rows.length,String(g.id))))
 $('category').value=String(current.id)
 $('scene').hidden=current.id<=0
 $('editGroup').hidden=$('floatGroup').hidden=!!floatKey||current.id<=0
 if(floatGroup){
   $('paneTitle').textContent=current.id===floatGroup?current.name:'分组已解散'
   if(current.id!==floatGroup)return []
 }
 return current.rows
}
function applyGroup(id){
 if(floatGroup)return
 groupFilter=id;if(!floatKey)localStorage.setItem('paneGroup',String(id))
 cursor=0;$('search').value='';$('basket').scrollTop=0;paint()
 note(id===0?'在全部应用中拖动排序':'在当前分组搜索 · 切回全部可拖动排序')
}
function matches(){return paneSearch.filter(state.apps||[],$('groupSearch').value.trim().toLowerCase())}
function countMembers(){
 const rows=matches()
 $('groupCount').textContent='已选 '+chosenMembers.size+' 项'
 $('groupAll').disabled=!rows.length
 $('groupAll').textContent=rows.length&&rows.every(a=>chosenMembers.has(a.id))?'取消全选当前结果':'全选当前结果'
}
function drawMembers(){
 const rows=matches()
 $('members').replaceChildren(...rows.map(a=>{
   const label=element('label'),box=element('input')
   box.type='checkbox';box.checked=chosenMembers.has(a.id)
   box.onchange=()=>{if(box.checked)chosenMembers.add(a.id);else chosenMembers.delete(a.id);countMembers()}
   label.append(box,appIcon(a),info(a.name,a.exe?name(a.exe):a.source,a.exe||a.source))
   return label
 }))
 if(!rows.length)$('members').textContent='没有匹配的应用'
 countMembers()
}
function openGroup(group){
 if(busy)return
 editingGroup=group?.id||0
 chosenMembers.clear()
 for(const id of group?.ids||[])chosenMembers.add(id)
 $('groupTitle').textContent=group?'编辑分组':'新建分组'
 $('groupName').value=group?.name||''
 $('groupSearch').value='';$('groupError').textContent=''
 $('groupDelete').hidden=!group
 drawMembers();$('groupDialog').showModal();$('members').scrollTop=0;$('groupName').focus()
}
async function commitGroup(remove){
 if(remove&&!confirm('解散该分组？所有应用、星标和其他分组都会保留。'))return
 if(!remove&&!$('groupName').value.trim()){$('groupError').textContent='请填写组名';return}
 $('groupSave').disabled=$('groupDelete').disabled=true
 try{
   const result=remove?await api.dropGroup(editingGroup):await api.saveGroup(editingGroup,$('groupName').value,[...chosenMembers])
   state.groups=result.groups;$('groupDialog').close();applyGroup(result.active)
   note(remove?'已解散分组，应用已保留':'分组已保存 · 同一应用可以加入多个组')
 }catch(e){$('groupError').textContent=e.message.split('Error: ').pop()}
 finally{$('groupSave').disabled=$('groupDelete').disabled=false}
}
$('category').onchange=()=>applyGroup(Number($('category').value))
const draftNote=$('noteDraft'),noteBox=$('noteBox'),saveNote=$('noteSave')
$('quickNote').onclick=()=>{
 if(busy)return
 noteBox.showModal()
 draftNote.focus()
}
draftNote.oninput=()=>{saveNote.disabled=!draftNote.value.trim();$('noteStatus').textContent=draftNote.value.length+' / 4000'}
function appendClip({text,link,error}){
 if(busy||!noteBox.open)return
 const warn=message=>{$('noteStatus').textContent=message}
 if(error)return warn(error)
 if(typeof text!=='string'||!text.trim()||text.includes('\0'))return warn('没有可用的剪贴板文字')
 let value=text.replace(/\r\n?/g,'\n')
 if(link){
   try{
     const raw=value.trim()
     if(!/^https?:\/\//i.test(raw)||/[\s<>\\]/.test(raw))throw Error()
     const url=new URL(raw)
     if(url.username||url.password)throw Error()
     url.search=url.hash=''
     value='<'+url.href+'>'
   }catch{return warn('需要一条不含账号密码的 HTTP 或 HTTPS 网址')}
 }
 const old=draftNote.value
 if(old===value||old.endsWith('\n'+value))return warn('草稿末尾已有相同内容')
 const addition=(old&&!old.endsWith('\n')?'\n':'')+value
 if(old.length+addition.length>4000)return warn('合并后超过 4000 字，草稿未改动')
 draftNote.setRangeText(addition,old.length,old.length,'end')
 draftNote.oninput()
 draftNote.focus()
 if(link)warn('已去掉查询参数和片段，请核对链接是否完整')
}
noteBox.addEventListener('note-clip',event=>appendClip(JSON.parse(event.detail)))
$('noteCancel').onclick=()=>noteBox.close()
noteBox.oncancel=e=>{if(busy)e.preventDefault()}
const vaultPick=$('vaultPick'),vaultQuery=$('vaultQuery'),vaultResults=$('vaultResults')
let vaultData,noteRows=[],notePage=0
const pageSize=80
function noteNavigation(locked){
 $('notesPrev').disabled=locked||notePage===0
 $('notesNext').disabled=locked||(notePage+1)*pageSize>=noteRows.length
 $('notesPage').disabled=locked
}
function showNotesPage(page){
 const start=page*pageSize
 if(!Number.isInteger(page)||page<0||(page&&start>=noteRows.length))return
 notePage=page
 $('notesPage').value=String(page)
 vaultResults.replaceChildren(new Option('未选目标 · 手动选文件',''),...noteRows.slice(start,start+pageSize).map(r=>new Option(r.name,r.id)))
 vaultResults.onchange()
 noteNavigation(busy)
}
$('notesPrev').onclick=()=>{if(!busy)showNotesPage(notePage-1)}
$('notesNext').onclick=()=>{if(!busy)showNotesPage(notePage+1)}
$('notesPage').onchange=()=>{if(!busy)showNotesPage(Number($('notesPage').value))}
let showingBodies=false,bodyEpoch=0
function resetBodyMatches(){
 bodyEpoch++
 if(showingBodies||searching){
   filterNotes()
   $('noteStatus').textContent='索引已清除，已返回名称筛选'
 }
}
function filterNotes(result){
 if(!vaultData)return
 const query=vaultQuery.value.trim().toLowerCase().replaceAll('/','\\')
 const ids=result?.matches?new Set(result.matches):null
 showingBodies=!!ids
 const found=vaultData.rows.filter(r=>ids?ids.has(r.id):r.name.toLowerCase().includes(query))
 noteRows=found
 const pages=Math.ceil(found.length/pageSize)
 $('notePages').hidden=pages<=1
 $('notesPage').replaceChildren(...Array.from({length:pages},(_,i)=>new Option((i+1)+' / '+pages,String(i))))
 showNotesPage(0)
 $('vaultStatus').textContent=vaultData.label+' · '+found.length+' 篇'+(pages>1?'，共 '+pages+' 页':'')+(vaultData.partial?' · 目录未扫全':'')
 if(ids)$('vaultStatus').textContent+=' · 正文命中'+(result.skipped?' · 跳过 '+result.skipped+' 篇':'')
}
vaultResults.onchange=()=>{$('openNote').disabled=!vaultResults.value;saveNote.textContent=vaultResults.value?'核对并追加…':'选择笔记…'}
vaultQuery.oninput=()=>filterNotes()
let searching=false,indexingNotes=false
let indexRun=0
function displayIndex(run,status){
 if(!indexingNotes||run!==indexRun||!status?.active)return
 $('pauseIndex').hidden=false
 $('pauseIndex').textContent=status.paused?'继续':'暂停'
 $('noteStatus').textContent=(status.paused?'已请求暂停，当前文件处理完后停下':'正在更新索引')+' · '+status.done+' / '+status.total
}
$('pauseIndex').onclick=async()=>{
 const run=indexRun
 try{displayIndex(run,await api.pauseIndex($('pauseIndex').textContent==='暂停'))}
 catch(e){if(indexingNotes)$('noteStatus').textContent=e.message}
}
$('buildIndex').onclick=async()=>{
 if(indexingNotes){await api.cancelNotes();return}
 if(busy)return
 indexingNotes=true
 const run=++indexRun
 const timer=setInterval(()=>api.indexProgress().then(status=>displayIndex(run,status)).catch(()=>{}),250)
 $('clearIndex').hidden=true
 setNoteBusy(true)
 $('buildIndex').textContent='取消索引'
 $('noteStatus').textContent='等待确认或正在更新本机索引…'
 try{
   const result=await api.buildIndex()
   if(result.listing){
     vaultData=result.listing
     filterNotes()
   }
   $('noteStatus').textContent=result.canceled?'已取消，原索引未改动':'已索引 '+result.indexed+' 篇，复用 '+result.reused+'，跳过 '+result.skipped+'。目录已刷新，请重新选择追加目标。'
 }catch(e){$('noteStatus').textContent=e.message}
 finally{
   clearInterval(timer)
   $('clearIndex').hidden=false
   $('pauseIndex').hidden=true
   indexingNotes=false;setNoteBusy(false);$('buildIndex').textContent='更新或复用索引…'}
}
$('clearIndex').onclick=async()=>{
 if(busy)return
 setNoteBusy(true)
 try{
   const result=await api.clearIndex()
   if(result.cleared)resetBodyMatches()
   $('noteStatus').textContent=result.cleared?'已清除本地索引和各窗口正文缓存，仍可按需搜索':'未清除'
 }catch(e){$('noteStatus').textContent=e.message}
 finally{setNoteBusy(false)}
}
$('bodySearch').onclick=async()=>{
 if(searching){await api.cancelNotes();return}
 if(busy)return
 searching=true
 const epoch=bodyEpoch
 setNoteBusy(true)
 $('bodySearch').textContent='取消搜索'
 $('vaultStatus').textContent='正在本地查找正文…'
 try{
   const data=await api.searchNotes(vaultQuery.value)
   if(epoch!==bodyEpoch)return
   if(data.canceled){filterNotes();$('noteStatus').textContent='搜索已取消'}
   else{filterNotes(data);$('noteStatus').textContent=(data.excluded?'索引排除 '+data.excluded+' 篇。':'')+(data.indexed?'候选最多 256 MiB，未索引部分最多 32 MiB。':'按需搜索最多 32 MiB。')+'正文缓存关闭清除，磁盘索引单独清除。'}
 }catch(e){filterNotes();$('noteStatus').textContent=e.message}
 finally{searching=false;setNoteBusy(false);$('bodySearch').textContent='搜索正文'}
}
$('openNote').onclick=async()=>{
 if(busy||!vaultResults.value)return
 setNoteBusy(true)
 try{await api.openNote(vaultResults.value);$('noteStatus').textContent='已请求 Obsidian 打开，草稿保留'}
 catch(e){$('noteStatus').textContent=e.message}
 finally{setNoteBusy(false)}
}
function setNoteBusy(value){
 noteNavigation(value)
 $('openNote').disabled=value||!vaultResults.value
 $('buildIndex').disabled=value&&!indexingNotes
 $('clearIndex').disabled=value
 $('bodySearch').disabled=value&&!searching
 busy=$('clipText').disabled=$('clipLink').disabled=draftNote.disabled=$('refreshVault').disabled=vaultPick.disabled=vaultQuery.disabled=vaultResults.disabled=$('noteCancel').disabled=value
 saveNote.disabled=value||!draftNote.value.trim()
}
vaultPick.onclick=()=>loadVault(false)
$('refreshVault').onclick=()=>loadVault(true)
async function loadVault(refresh){
 if(busy)return
 setNoteBusy(true)
 vaultPick.textContent='读取中…'
 try{
   const data=await (refresh?api.refreshVault():api.pickVault())
   if(data.canceled)return
   vaultData=data
   if(!refresh)vaultQuery.value=''
   $('vaultSearch').hidden=false
   filterNotes()
   $('noteStatus').textContent=refresh?'已刷新，请重新核对目标笔记':''
 }catch(e){$('noteStatus').textContent=e.message}
 finally{setNoteBusy(false);vaultPick.textContent=vaultData?'重选目录…':'选库检索…';if(vaultData)vaultQuery.focus()}
}
noteBox.onclose=()=>{api.cancelNotes().catch(()=>{});draftNote.value='';draftNote.oninput();vaultQuery.value='';filterNotes()}
saveNote.onclick=async()=>{
 if(busy||!draftNote.value.trim())return
 setNoteBusy(true)
 try{
   const result=await api.captureNote(draftNote.value,vaultResults.value||undefined)
   if(result.canceled){$('noteStatus').textContent='未写入，已保留输入内容';return}
   noteBox.close()
   note('已追加到 '+result.name+' · 备份 '+result.backup)
 }catch(e){$('noteStatus').textContent=e.message}
 finally{setNoteBusy(false)}
}
$('scene').onclick=()=>{
 if(busy)return
 const group=state.groups.find(g=>g.id===groupFilter)
 if(!group)return
 const list=$('sceneList'),folder=$('sceneFolder'),box=$('sceneBox'),go=$('sceneRun')
 const key='scene-v1-'+group.id
 let saved,original
 try{
   original=localStorage.getItem(key)
   saved=JSON.parse(original)
   if(saved&&!Array.isArray(saved.items))saved={items:[]}
 }catch{if(original)saved={items:[]}}
 const save=$('sceneSave')
 $('sceneName').textContent=group.name+' · 工作场景'
 list.replaceChildren()
 const ids=new Set(group.ids)
 const rows=state.apps.filter(a=>ids.has(a.id))
 for(const a of rows){
   const label=element('label'),input=element('input')
   input.type='checkbox';input.value=String(a.id)
   input.disabled=!a.sceneReady
   input.checked=!!a.sceneReady&&(saved?!!saved.items.some(i=>i?.id===a.id&&i.exe===a.exe):rows.length<=8)
   label.append(input,info(a.name,a.sceneReady?a.exe:'请单独打开',a.exe||a.name))
   list.append(label)
 }
 folder.replaceChildren(new Option('不打开目录',''),...state.pins.filter(p=>!state.disabled?.includes(p)).map(p=>new Option(name(p),p)))
 folder.value=saved?.folder||''
 if(folder.selectedIndex<0)folder.selectedIndex=0
 const checked=()=>Array.from(list.querySelectorAll(':checked'),e=>Number(e.value))
 const missing=saved?saved.items.length-checked().length:0
 const warnings=[missing>0?missing+' 个已存应用不再匹配':'',saved?.folder&&!folder.value?'已存目录不可用':''].filter(Boolean)
 const warning=warnings.length?'。'+warnings.join('，')+'，请重新选择。':''
 function persist(selected,dir){
   try{
     if(localStorage.getItem(key)!==original)return '场景已在其他窗口更新，请重新打开核对。'
     localStorage.setItem(key,JSON.stringify({items:rows.filter(a=>selected.includes(a.id)).map(a=>({id:a.id,exe:a.exe})),folder:dir}))
     return ''
   }catch{return '场景未保存，请检查本机存储。'}
 }
 function sync(){
   const count=checked().length
   folder.title=folder.value
   $('sceneInfo').textContent='已选 '+count+' 个应用'+(folder.value?' · '+folder.value:'')
   $('sceneInfo').textContent+=count>8?' · 最多 8 个应用':warning
   save.disabled=go.disabled=count>8||(!count&&!folder.value)
 }
 list.onchange=folder.onchange=sync;sync()
 $('sceneCancel').onclick=()=>box.close()
 save.onclick=()=>{
   if(busy||save.disabled)return
   if(warning&&!confirm(warnings.join('，')+'。用当前选择替换此场景？'))return
   const error=persist(checked(),folder.value)
   if(error){$('sceneInfo').textContent=error;return}
   box.close()
   note('已保存「'+group.name+'」场景，未打开任何项目。')
 }
 go.onclick=()=>{
   if(busy||go.disabled)return
   const selected=checked(),dir=folder.value
   box.close()
   run(async()=>{
     const result=await api.scene(group.id,selected,dir,selected.map(id=>rows.find(a=>a.id===id)?.exe))
     if(result){
       const message=warning?'已保留原场景。如需替换，请点「仅保存」。':persist(selected,dir)
       if(message)result.notice=[result.notice,message].filter(Boolean).join(' · ')
     }
     return result
   })
 }
 box.showModal()
}
$('newGroup').onclick=()=>openGroup()
$('editGroup').onclick=()=>openGroup(state.groups?.find(g=>g.id===groupFilter))
$('groupSearch').oninput=()=>{drawMembers();$('members').scrollTop=0}
$('groupAll').onclick=()=>{
 const rows=matches(),clear=rows.every(a=>chosenMembers.has(a.id))
 for(const a of rows)if(clear)chosenMembers.delete(a.id);else chosenMembers.add(a.id)
 drawMembers()
}
$('groupCancel').onclick=()=>$('groupDialog').close()
$('groupSave').onclick=()=>commitGroup(false)
$('groupDelete').onclick=()=>commitGroup(true)
let proofId=null,stopProof=false
function fileLocations(row){
 if(busy)return
 const box=$('fileLocations')
 $('originalPath').textContent=row.path
 $('copyPath').textContent=row.output
 $('locateOriginal').disabled=row.availability!=='可用'
 for(const [key,op] of [['locateOriginal','locate'],['locateCopy','locateCopy']]){
   $(key).onclick=()=>{box.close();run(()=>api.access(row.id,op))}
 }
 const verify=$('verifyPair'),status=$('proofStatus')
 status.textContent='手动核对将读取两份文件，保留原件与副本。'
 verify.disabled=row.availability!=='可用'
 box.oncancel=e=>{if(busy)e.preventDefault()}
 verify.onclick=async()=>{
   if(busy){stopProof=true;if(proofId)api.stopCopy(proofId);return}
   busy=true
   verify.textContent='停止核对'
   for(const key of ['locateOriginal','locateCopy','closeLocations'])$(key).disabled=true
   status.textContent='正在本机读取并核对两份文件…'
   try{
     const result=await api.verifyPair(row.id,row.batch)
     if(result.source!==row.path||result.copy!==row.output)throw Error('记录已变化，请刷新')
     status.textContent=(result.reviewed?'已解除本批提醒，保留双份。':'')+'本次核对一致 · '+result.bytes+' 字节 · SHA-256 '+result.hash
   }catch(e){status.textContent='未确认一致，请保留双份。'+e.message.split('Error: ').pop()}
   finally{
     busy=false
     proofId=null;stopProof=false
     verify.textContent='核对两份 SHA-256'
     for(const key of ['locateOriginal','locateCopy','closeLocations'])$(key).disabled=false
   }
 }
 $('closeLocations').onclick=()=>box.close()
 box.showModal()
}
function paint(){
 window.drawDock?.()

 window.panelGlass?.()


 $('items').replaceChildren()
 for(const id of ['selectLine','dest','pins','send'])$(id).hidden=applications
 $('groupBar').hidden=!applications||!!floatGroup
 $('softwareImports').hidden=!applications
 $('fileImports').hidden=applications
 $('pick').textContent=applications?'选择应用':'添加文件'
 window.updateWorkspace?.()
 $('search').placeholder=applications?'搜索软件、首字母或路径':'搜索文件名或路径'
 $('search').setAttribute('aria-label',$('search').placeholder)
 $('hint').textContent=$('search').value.trim()?'没有匹配项，点击清空搜索':applications?'拖入软件或快捷方式':'拖入文件，保留原件'
 if(applications){
   const query=$('search').value.trim().toLowerCase()
   const entries=paneSearch.filter(groupView(),query)
   const details=paneSearch.details(state.apps)
   $('total').textContent=entries.length+' 个软件'
   for(const a of entries){
     const row=element('div',undefined,'row')
     const start=e=>run(()=>api.access(a.id,a.exe&&e?.ctrlKey?'manageWindow':e?.shiftKey?'newApp':'launchApp'))
     const b=button('',a.name+'\n'+(a.exe?a.exe+'\n来源：':'')+a.source,start)
     b.className='target application'
     b.title+=!a.exe?'\n右键启动或结束，Shift + 右键更换图标':'\nCtrl + 单击管理窗口，Shift + 单击新开，右键启动或结束，Shift + 右键更换图标'
     b.oncontextmenu=e=>{e.preventDefault();if(e.shiftKey)changeAppIcon(a);else run(()=>api.access(a.id,'appMenu'))}
     b.append(appIcon(a),info(a.name,details.get(a.id)||(a.exe?name(a.exe):a.kind==='shell'?'系统入口':'商店应用'),b.title))
     if(!query&&!groupFilter)sortable(row,b,a)
     const star=button(a.favorite?'★':'☆',a.favorite?'取消置顶':'置顶',()=>run(()=>api.access(a.id,'favoriteApp')))
     star.className='star'
     star.setAttribute('aria-pressed',String(!!a.favorite))
     star.setAttribute('aria-label',star.title+' '+a.name)
     row.append(b,star,!a.exe?button('改名','仅修改 Pane 名称',()=>renameEntry(a)):button('定位',a.exe,()=>run(()=>api.access(a.id,'showApp'))),button('×','仅从应用列表移除',()=>run(()=>api.access(a.id,'removeApp'))))
     $('items').append(row)
   }
   highlight()
   summary()
   return
 }
 for(const r of filtered()){
   const row=element('div',undefined,'row'),label=element('label'),box=element('input')
   box.type='checkbox';box.checked=selected.has(r.id);box.disabled=!writable(r)
   box.onchange=()=>{if(box.checked)selected.add(r.id);else selected.delete(r.id);summary()}
   const status=[r.keepBoth&&r.state==='done'?'已复制 · 双份待核对':labels[r.state],size(r.bytes),r.reason||r.availability].join(' · ')
   label.append(box,info(name(r.path),status,r.path+'\n'+r.output+'\n'+status))
   row.append(label)
   const launch=/\.(lnk|exe)$/i.test(r.path)
   const open=button(launch?'启动':'打开',r.path,()=>run(()=>api.access(r.id,'openItem')))
   open.disabled=r.availability!=='可用'
   const changed=r.availability==='已变化'&&['ready','failed'].includes(r.state)
   const action=r.state==='moved'?button('撤销','核对并移回 '+r.output,()=>run(()=>api.relocate(r.id,null,true))):changed?button('更新','核对当前文件并更新引用',()=>run(()=>api.renew(r.id))):open
   const copy=r.state==='done'&&r.output&&r.outputStamp
   const locate=copy?button('定位','定位原件或已投递的副本',()=>fileLocations(r)):
     button('定位','在资源管理器中显示原件',()=>run(()=>api.access(r.id,'locate')))
   locate.disabled=!copy&&r.availability!=='可用'
   row.append(action,locate)
   if(r.state==='moved')row.append(button('×','移除记录后不能直接撤销移动',()=>{
     if(confirm('移除记录后不能在这里撤销移动。文件保留在 '+r.path+'。确认移除记录？'))run(()=>api.remove([r.id]))
   }))
   else if(r.state==='sending')row.append(button('核对','检查中断的投递，恢复或移除记录',()=>run(()=>api.review([r.id]))))
   else row.append(button('×','仅移除引用',()=>run(()=>api.remove([r.id]))))
   $('items').append(row)
 }
 $('pins').replaceChildren()
 if(!state.pins.length)$('pins').textContent='选择一个已有目录作为投递目标。'
 for(const dir of state.pins){
   const row=element('div',undefined,'row')
   const b=button('',dir,()=>{target=dir;if(!floatKey)localStorage.setItem('target',dir);paint()})
   b.className='target'+(target===dir?' active':'')
   const disabled=state.disabled?.includes(dir)
   b.disabled=disabled
   b.append(info(name(dir),disabled?'不可用 · 需重新固定':dir,dir))
   if(!disabled)dropZone(b,dir)
   row.append(b,button('打开','打开目录',()=>run(()=>api.open(dir))),button('×','取消固定',()=>run(()=>api.unpin(dir))))
   if(disabled)row.children[1].disabled=true
   $('pins').append(row)
 }
 summary()
}
function importGroup(){
 return applications&&!$('search').value.trim()&&groupFilter>0&&state.groups?.some(g=>g.id===groupFilter)?groupFilter:0
}
function chooseScan({scan,audit=false,catalog},initialGroup=groupFilter){
 const box=$('scanBox'),filter=$('scanFilter'),dest=$('scanGroup'),all=$('scanAll')
 const query=$('scanQuery'),only=$('scanOnly')
 query.value=''
 const chosen=new Set(),rows=scan.map((r,i)=>({...r,i,keywords:[r.name,paneSearch.initials(r.name),r.source,r.exe,r.previous].join('\n').toLowerCase()}))
 dest.replaceChildren(new Option('不加入分组','0'),...(state.groups||[]).map(g=>new Option('加入 · '+g.name,g.id)))
 dest.hidden=audit||!!floatGroup
 dest.value=String(!audit&&initialGroup>0?initialGroup:0)
 $('scanTitle').textContent=audit?'失效应用检查':catalog==='shell'?'添加系统入口':catalog==='store'?'添加商店应用':'导入预览'
 $('scanSave').textContent=audit?'修复所选':'添加所选'
 $('scanCancel').textContent=audit?'关闭':'取消'
 const statuses=audit?['可修复','需检查']:['新增','更新','已有','跳过']
 filter.replaceChildren(...['全部',...statuses].map(k=>new Option(k,k)))
 filter.value='全部'
 $('scanSummary').textContent=statuses.map(k=>k+' '+rows.filter(r=>r.status===k).length).join(' · ')
 if(!audit&&!catalog)for(const r of rows)if(!r.error&&r.status!=='已有')chosen.add(r.i)
 function draw(){
   const q=query.value.trim().toLowerCase()
   const visible=rows.filter(r=>(filter.value==='全部'||r.status===filter.value)&&r.keywords.includes(q))
   const valid=visible.filter(r=>!r.error)
   function update(){
     only.disabled=all.disabled=!valid.length
     all.textContent=valid.length&&valid.every(r=>chosen.has(r.i))?'取消全选当前结果':'全选当前结果'
     const hidden=chosen.size-valid.filter(r=>chosen.has(r.i)).length
     $('scanCount').textContent='已选 '+chosen.size+' 项'+(hidden?'（隐藏 '+hidden+' 项）':'')
     $('scanSave').disabled=!chosen.size
   }
   only.onclick=()=>{chosen.clear();for(const r of valid)chosen.add(r.i);draw()}
   all.onclick=()=>{
     const clear=valid.every(r=>chosen.has(r.i))
     for(const r of valid)clear?chosen.delete(r.i):chosen.add(r.i)
     draw()
   }
   const list=$('scanRows')
   list.replaceChildren()
   if(!visible.length)list.textContent=audit&&!rows.length?'检查完成，未发现失效程序。':catalog==='store'&&!rows.length?'开始菜单中未找到打包应用':'没有符合条件的入口'
   for(const r of visible){
     const label=document.createElement('label'),check=document.createElement('input')
     check.type='checkbox';check.checked=chosen.has(r.i);check.disabled=!!r.error
     check.onchange=()=>{check.checked?chosen.add(r.i):chosen.delete(r.i);update()}
     const info=document.createElement('div')
     info.textContent=r.status+' · '+r.name
     if(audit)info.append(element('small','原位置：'+r.previous),element('small','来源：'+r.source))
     if(catalog)info.append(element('small',r.source))
     else info.append(element('small',r.error||(audit?'新目标：':'')+r.exe))
     if(!catalog&&!r.error)info.append(element('small','参数：'+(r.args||'无')),element('small','工作目录：'+r.cwd))
     label.title=r.source;label.append(check,info);list.append(label)
   }
   update()
 }
 query.oninput=filter.onchange=()=>{draw();$('scanRows').scrollTop=0}
 return new Promise(resolve=>{
   let result=null
   box.onclose=()=>resolve(result)
   $('scanCancel').onclick=()=>box.close()
   $('scanSave').onclick=()=>{result={ids:[...chosen],group:Number(dest.value)};box.close()}
   draw();box.showModal();$('scanRows').scrollTop=0
 })
}
async function run(fn,delivery=false){
 if(busy)return
 busy=true;summary();note('正在处理，请稍候…')
 try{
   const initialGroup=importGroup()
   let next=await fn()
   if(next?.scan){
     const choice=await chooseScan(next,initialGroup)
     if(!choice){await api.cancelScan(next.token);note('已取消，应用列表未更改');return}
     next=await api.commitScan(next.token,choice.ids,choice.group)
   }
   if(next?.prompt){
     delivery=true
     const first=next
     const choice=await askConflict(first.prompt)
     next=await api.resolve(first.prompt.token,choice)
     next={...next,added:first.added,errors:first.errors.concat(next.errors)}
   }
   if(!next){note('就绪');return}
   if(next.appliedDock)window.applyDockPreferences(next.appliedDock)
   if(next.cfg)delay=next.cfg.delay
   if(next.imported){iconCache.clear();if(!floatKey){groupFilter=next.group||0;localStorage.setItem('paneGroup',String(groupFilter));section(true)}}
   else if(next.added.length||(fn!==api.list&&next.pins.length>state.pins.length))section(false)
   pruneIcons(next.apps||[])
   state=next
   target=deliveryTarget(target,next.pins,next.disabled,next.pinned)
   if(target!==null&&!floatKey)localStorage.setItem('target',target)
   for(const id of state.added)selected.add(id)
   for(const id of selected)if(!state.rows.some(r=>r.id===id&&writable(r)))selected.delete(id)
   const done=state.results.filter(x=>x.state==='done').length
   const errors=state.errors.concat(state.results.filter(x=>x.reason).map(x=>x.reason))
   const completed=new Set(state.results.map(r=>r.id))
   const prior=new Set(state.rows.filter(r=>!writable(r)&&!completed.has(r.id)).map(r=>r.id))
   const skipped=state.added.filter(id=>prior.has(id)).length
   note([state.notice,state.skipped?'跳过重名 '+state.skipped+' 项':'',state.results.length?'已复制 '+done+' 项':'',errors.length?'异常 '+errors.length+' 项 · '+errors[0]:'',skipped?'已处理或待核对 '+skipped+' 项':''].filter(Boolean).join(' / '))
 }catch(e){
   let reason=e.message.split("Error: ").pop()
   if(delivery){
     try{
       const fresh=await api.list()
       const nextTarget=deliveryTarget(target,fresh.pins,fresh.disabled)
       for(const id of selected)if(!fresh.rows.some(r=>r.id===id&&writable(r)))selected.delete(id)
       state=fresh
       target=nextTarget
     }catch{
       target=''
       reason+=' · 无法刷新，请重新核对目的地'
     }
     if(!floatKey&&target==='')localStorage.setItem('target','')
   }
   note(reason)
 }
 finally{busy=false;paint()}
}
function deliveryTarget(previous,pins,disabled=[],chosen){
 const valid=pins.filter(dir=>!disabled.includes(dir))
 if(chosen&&valid.includes(chosen))return chosen
 if(valid.includes(previous))return previous
 // Empty string remembers an invalidated choice across reloads.
 if(previous==null&&pins.length===1&&valid.length===1)return valid[0]
 return previous==null&&!pins.length?null:''
}
function describeDockDrop(previous,next){
 const known=new Set(previous.map(r=>r.id)),ids=new Set(next.added)
 let added=0
 for(const id of ids)if(!known.has(id))added++
 const duplicate=ids.size-added,errors=next.errors.length
 const message=[added?'已暂存 '+added+' 项':'',duplicate?'已在架上 '+duplicate+' 项':'',
   errors?'失败 '+errors+' 项':'',next.notice].filter(Boolean).join(' · ')
 return {message:message||'未添加新项目',shelf:ids.size>0}
}
function dropZone(el,dir,dockGroup){
 el.ondragover=e=>{
   if(dragApp){e.preventDefault();e.dataTransfer.dropEffect='none';return}
   e.preventDefault();e.dataTransfer.dropEffect=busy?'none':'copy'
   if(!busy){el.classList.add('over');note(dir?'复制到 '+dir:applications||dockGroup?(floatKey?'导入 EXE 或快捷方式':'导入应用，其他文件加入暂存架'):(floatKey?'加入暂存架，保留原件':'导入快捷方式，其他文件加入暂存架'))}
 }
 el.ondragleave=e=>{if(dragApp)return;if(!el.contains(e.relatedTarget)){el.classList.remove('over');if(!busy)note('松手前可按 Esc 取消')}}
 el.ondrop=e=>{
   e.preventDefault();el.classList.remove('over')
   const files=Array.from(e.dataTransfer.files)
   if(!files.length||dragApp||busy)return
   const group=dir?0:dockGroup?dockGroup():importGroup()
   run(async()=>{
     try{
       const next=await api.drop(files,dir,group,!dir&&(applications||!!dockGroup))
       if(dockGroup&&next?.added){
         const result=describeDockDrop(state.rows,next)
         window.dockFeedback(result.message,result.shelf)
       }
       return next
     }catch(e){
       if(dockGroup)window.dockFeedback('拖放失败，请检查文件是否仍可访问',false)
       throw e
     }
   },!!dir)
 }
}
document.ondragover=e=>e.preventDefault()
document.ondrop=e=>e.preventDefault()
dropZone($('basket'))
$('pick').onclick=()=>{
 const group=importGroup(),appDrop=applications
 run(()=>api.pick(group,appDrop))
}
$('apps').onclick=()=>{section(true);paint();note('')}
$('files').onclick=()=>{section(false);paint();note('')}
$('hint').onclick=()=>$('search').value.trim()?clearSearch():$('pick').click()
function renameEntry(a){
 if(busy)return
 const box=$('renameBox'),input=$('entryName')
 box.returnValue=''
 input.value=a.name
 box.onclose=()=>{if(box.returnValue==='save')run(()=>api.renameEntry(a.id,input.value))}
 box.showModal()
 input.select()
}
$('systemEntries').onclick=()=>run(()=>api.catalog('shell'))
$('storeEntries').onclick=()=>run(()=>api.catalog('store'))
$('auditApps').onclick=()=>run(api.auditApps)
$('desktop').onclick=()=>run(()=>api.desktop(importGroup()))
$('folder').onclick=()=>run(()=>api.folder(importGroup()))

$('pin').onclick=()=>run(api.pin)
$('reload').onclick=()=>{iconCache.clear();return run(api.list)}
api.copyProgress?.(progress=>{
 if(progress.proof){proofId=progress.finished?null:progress.id;if(proofId&&stopProof)api.stopCopy(proofId);return}
 if(progress.finished){
   if(transfer?.id===progress.id){transfer=null;summary()}
   return
 }
 transfer={...progress,stopping:transfer?.id===progress.id&&transfer.stopping}
 paintTransfer()
})
$('moveFile').onclick=()=>{
 const {ids,hidden}=shelfSelection()
 if(!busy&&target&&!hidden&&ids.length===1)run(()=>api.relocate(ids[0],target))
}
$('send').onclick=sendOrStop
$('resumeBatch').onclick=()=>{
 const rows=unfinished()
 if(busy||!rows.length)return
 $('search').value=''
 selected.clear()
 for(const row of rows)selected.add(row.id)
 paint()
 note('已选 '+rows.length+' 个未完成项，请核对后复制到 '+target)
}
$('all').onclick=()=>{
 const rows=filtered().filter(writable),clear=rows.every(r=>selected.has(r.id))
 for(const r of rows)if(clear)selected.delete(r.id);else selected.add(r.id)
 paint()
}
$('search').onfocus=()=>highlight(true)
$('search').onblur=()=>highlight()
$('search').oninput=()=>{cursor=0;paint();$('basket').scrollTop=0}
let pendingReferences=0,waitingReferences=false
api.incoming?.(()=>{pendingReferences++;receivePending()})
async function receivePending(){
 if(isDock||floatKey||waitingReferences||!pendingReferences)return
 waitingReferences=true
 if(busy||dragApp||document.querySelector('dialog[open]')){
   setTimeout(()=>{waitingReferences=false;receivePending()},400)
   return
 }
 try{
   pendingReferences--
   section(false)
   $('search').value=''
   await run(api.receiveReferences)
 }finally{waitingReferences=false;receivePending()}
}
api.shakeFiles?.(()=>{
 if(busy||dragApp||floatKey||isDock||windowGesture||document.querySelector('dialog[open]'))return
 fileHoverUntil=Date.now()+3200
 section(false)
 $('search').value=''
 paint()
 $('pins').scrollTop=0
 note('拖到暂存架保留引用，拖到固定目录复制。')
 api.fold(false,'shake')
})
api.fileShortcut(()=>{
 if(busy||dragApp||floatKey||isDock||document.querySelector('dialog[open]'))return
 section(false)
 $('search').value=''
 paint()
 run(()=>api.pickReferences())
})
api.focusSearch(()=>{
 if(document.querySelector('dialog:modal'))return
 const field=$('inbox').open?$('inboxQuery'):$('search')
 field.focus();field.select()
})
function clearSearch(){
 cursor=0
 $('search').value=''
 paint()
 $('basket').scrollTop=0
}
$('search').onkeydown=e=>{

 if(e.isComposing||busy)return
 if(applications&&['ArrowUp','ArrowDown'].includes(e.key)){
   e.preventDefault();cursor+=e.key==='ArrowDown'?1:-1;highlight(true)
 }
 if(e.key==='Enter'&&applications&&!e.repeat){e.preventDefault();$('items').querySelectorAll('.application')[cursor]?.click()}
 if(e.key==='Escape')clearSearch()
}
let placement={size:40,snap:true,auto:false,side:'right'},windowGesture=null,fileHoverUntil=0
function moveHandle(handle){
 let suppress=false
 handle.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary||busy||windowGesture)return
   suppress=false
   handle.setPointerCapture(e.pointerId)
   windowGesture={id:e.pointerId,x:e.screenX,y:e.screenY}
   api.sidebar('start')
 }
 handle.onpointermove=e=>{
   const g=windowGesture
   if(!g||e.pointerId!==g.id)return
   if(!suppress&&Math.hypot(e.screenX-g.x,e.screenY-g.y)<5)return
   suppress=true
   api.sidebar('move')
 }
 function finish(e){
   if(windowGesture?.id!==e.pointerId)return
   windowGesture=null
   const dropped=e.type==='pointerup'&&suppress
   api.sidebar(dropped?'end':'cancel')
 }
 handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=finish
 handle.addEventListener('click',e=>{
   if(suppress&&e.detail){e.stopImmediatePropagation();e.preventDefault();suppress=false}
 },true)
}
moveHandle($('edge'))
moveHandle($('movePanel'))
window.addEventListener('blur',()=>{
 clearHover()
 if(windowGesture){windowGesture=null;api.sidebar('cancel')}
})
document.addEventListener('dragover',()=>{fileHoverUntil=Date.now()+1500},true)
api.autoFold(small=>{
 if(!busy&&!dragApp&&!windowGesture&&!timer&&Date.now()>fileHoverUntil&&
   !document.querySelector('dialog[open],:popover-open')&&
   !(small&&document.hasFocus()&&document.activeElement?.matches('input,textarea,select')))
   api.fold(small,true)
})
api.sidebarError(()=>note('位置保存失败，请检查数据目录是否可写'))
$('fold').onclick=()=>api.fold(true)
let timer
// A pinned panel does not need a polling timer. Wake it on deliberate hover.
let wakeTimer=null
function stopWake(){clearTimeout(wakeTimer);wakeTimer=null}
$('edge').addEventListener('pointermove',e=>{
 if(e.buttons||windowGesture||wakeTimer||placement.auto&&placement.side!=='free')return
 wakeTimer=setTimeout(()=>{
   wakeTimer=null
   if(!$('edge').hidden&&$('edge').matches(':hover')&&!busy&&!windowGesture&&!timer&&Date.now()>fileHoverUntil)api.fold(false,'hover')
 },350)
})
for(const name of ['pointerleave','pointerdown','dragenter'])$('edge').addEventListener(name,stopWake)
$('edge').onclick=()=>api.fold(false)
function clearHover(){clearTimeout(timer);timer=null}
function hoverDelivery(e,fromDock){
 if(!e.dataTransfer?.types?.includes('Files')||busy||dragApp||document.querySelector('dialog:modal'))return
 e.preventDefault()
 if(timer)return
 timer=setTimeout(()=>{
   timer=null
   if(busy||dragApp||document.querySelector('dialog:modal'))return
   if(fromDock?$('dock').hidden:($('edge').hidden||localStorage.getItem('fileEdge')==='off'))return
   applications=false
   $('search').value=''
   paint()
   $('pins').scrollTop=0
   note('松到固定目录直接复制，松到暂存架只添加引用。')
   if(fromDock)api.dock(false,{files:true,drag:true})
   else api.fold(false,'hover')
 },delay)
}
const fileKey=$('panelKey')
fileKey.title='拖文件到这里停留，展开固定目录和暂存架'
fileKey.ondragover=e=>hoverDelivery(e,true)
fileKey.ondragleave=e=>{if(!fileKey.contains(e.relatedTarget))clearHover()}
fileKey.ondrop=clearHover

document.addEventListener('drop',clearHover,true)
document.addEventListener('dragend',clearHover,true)
$('edge').ondragover=e=>{if(localStorage.getItem('fileEdge')!=='off')hoverDelivery(e,false)}
$('edge').ondragleave=clearHover
$('edge').ondrop=e=>{
 e.preventDefault()
 clearHover()
 if(busy||localStorage.getItem('fileEdge')==='off')return
 const files=Array.from(e.dataTransfer.files)
 api.fold(false)
 if(files.length)run(()=>api.drop(files,null,importGroup(),applications))
}
let pendingShelfHit=null
function queueShelfHit(hit){pendingShelfHit=hit}
function revealShelfHit(){
 const hit=pendingShelfHit
 pendingShelfHit=null
 const file=hit.type==='file'
 const found=file?state.rows.some(r=>!r.hidden&&r.id===hit.id&&r.path===hit.path):state.pins.includes(hit.path)
 section(false)
 if(found&&file)$('search').value=hit.path
 paint()
 if(!found){note('引用已移除，请重新搜索');return}
 const index=file?filtered().findIndex(r=>r.id===hit.id):state.pins.indexOf(hit.path)
 const row=$(file?'items':'pins').children[index]
 if(!row)return
 if(file)row.onkeydown=e=>{
   if(e.target!==row||e.key!=='Escape'||e.isComposing||e.keyCode===229||busy)return
   e.preventDefault()
   clearSearch()
   $('search').focus()
   note('已清空筛选，保留原有勾选')
 }
 row.tabIndex=-1
 row.focus({preventScroll:true})
 row.scrollIntoView({block:'nearest'})
 note((file?'暂存文件':'固定目录')+' · '+(hit.status||'仅查看')+' · '+name(hit.path)+(file?' · Esc 清空筛选':''))
}
api.peerState?.(update=>{
 if(update.indexCleared){resetBodyMatches();return}
 if(update.verifiedPair){
   const {id,batch}=update.verifiedPair
   const row=state.rows.find(item=>item.id===id&&item.batch===batch)
   if(row?.keepBoth){delete row.keepBoth;paint()}
   return
 }
 if(update.invalidateIcons)iconCache.clear()
 for(const key of ['rows','pins','disabled','apps','groups','hasBackup'])if(update[key]!==undefined)state[key]=update[key]
 if(update.cfg)delay=update.cfg.delay
 if(update.rows){
   target=deliveryTarget(target,state.pins,state.disabled)
   if(target===''&&!floatKey)localStorage.setItem('target','')
   for(const id of selected)if(!state.rows.some(r=>r.id===id&&writable(r)))selected.delete(id)
 }
 paint()
})
api.paneRoute?.(route=>{
 if(busy||document.querySelector('dialog:modal'))return
 if(route?.inbox){$('sourceSettings').click();return}
 if($('inbox').open)$('inbox').close()
 if(route?.hit){queueShelfHit(route.hit);revealShelfHit()}
 else if(route?.files){
   section(false);paint();$('pins').scrollTop=0
   if(route.drag)note('松到固定目录直接复制，松到暂存架只添加引用。')
 }else if(Number.isSafeInteger(route?.group)){section(true);applyGroup(route.group)}
})
api.layout((folded,shortcut,bar,settings)=>{
 stopWake()
 clearHover()
 if((folded||bar)&&$('agentBox').open)$('agentBox').close()
 if((folded||bar)&&$('quotaBox').open)$('quotaBox').close()
 if(settings)placement=settings
 document.body.dataset.side=placement.side
 $('dock').hidden=!bar
 window.dockLayout?.(bar)
 const panel=document.querySelector('main'),opening=panel.hidden&&!folded&&!bar
 $('edge').hidden=!folded;panel.hidden=folded||bar
 if(folded||bar)panel.classList.remove('pane-opening')
 else if(opening)panel.classList.add('pane-opening')
 window.panelGlass?.()
 if(folded)document.querySelector(':popover-open')?.hidePopover()
 if(!folded&&!bar&&pendingShelfHit)revealShelfHit()
 $('help').textContent=shortcut||'托盘唤起'
 $('help').title=shortcut?'快捷键唤起 Pane':'快捷键不可用，请使用托盘'

})
function askConflict({conflicts,target}){
 const modal=$('conflict')
 $('destination').textContent=conflicts.length+' 处重名 · 复制到 '+target
 $('pairs').replaceChildren()
 $('skip').textContent='跳过 '+conflicts.length+' 项'
 const description=f=>{
   const bytes=Number.isSafeInteger(f.bytes)?f.bytes.toLocaleString()+' 字节 · ':''
   return f.path+'\n'+bytes+new Date(f.time).toLocaleString()
 }
 const keepIds=new Set(),mixed=$('mixedKeep')
 mixed.hidden=true
 for(const c of conflicts){
   const origin=c.other.kind?'目标已有'+c.other.kind:'本批先选的文件'
   const pair=element('div',origin+'\n'+description(c.other)+'\n\n选择跳过时将保留在暂存架\n'+description(c.current))
   if(conflicts.length>1){
     const label=element('label'),check=element('input')
     check.type='checkbox'
     check.onchange=()=>{
       if(check.checked)keepIds.add(c.id)
       else keepIds.delete(c.id)
       mixed.hidden=!keepIds.size||keepIds.size===conflicts.length
       mixed.textContent='保留勾选的 '+keepIds.size+' 项，跳过其余 '+(conflicts.length-keepIds.size)+' 项'
     }
     label.append(check,' 此项保留两份')
     pair.append('\n',label)
   }
   $('pairs').append(pair)
 }
 return new Promise(resolve=>{
   mixed.onclick=()=>modal.close('mixed')
   modal.onclose=()=>resolve(modal.returnValue==='mixed'?[...keepIds]:modal.returnValue||'cancel')
   modal.returnValue=''
   for(const id of ['keep','skip','cancel'])$(id).onclick=()=>modal.close(id)
   modal.showModal()
   $('pairs').scrollTop=0
 })
}
function openGuide(first=false){
 const dialog=$('guide'),back=$('guideBack'),next=$('guideNext'),choices=$('guideChoices')
 if(dialog.open)return
 const steps=[
   ['把常用应用放进 Pane','把可信的 EXE 或快捷方式拖到应用列表。点「＋」选择桌面或文件夹，会直接导入快捷方式，包括启动参数。','单击图标启动。搜索支持名称、拼音首字母或 EXE 路径，回车打开选中项。'],
   ['拖到当前分组','先选「游戏」等具体分组，再拖入一个或多个应用。把同一来源拖到另一组时，原组也会保留。','全部、星标、未分组和搜索视图不会自动分组。批量导入前先选好目标分组。'],
   ['添加系统和商店应用','在「软件」页点「＋」再选「添加系统入口」，勾选此电脑或回收站。点「商店应用」可搜索开始菜单里已安装的打包应用，例如 ChatGPT。','选择目标组后点「添加所选」。点 × 仅移除 Pane 入口，不卸载应用，也不会清空回收站。'],
   ['拆出独立小窗','软件、文件和消息可在同一窗切换。把页签拖到窗外，即可独立显示。点右上角的更多按钮，可把所有小窗收回。','拖动标题或收起后的线段可移动位置。悬停或单击线段展开。点 Dock 四格展开 Pane，Ctrl + K 打开设置。'],
   ['暂存文件，保留原件','把文件拖到「文件」页先保存引用。固定目的地后选中文件发送，或拖到目录直接复制。移动原文件会使引用失效。','应用列表和导览选择保存在本机。导出设置默认不含固定目录，勾选后会包含本机路径。请勿公开 PaneData。'],
   ['选择初始分组','按需勾选，也可以留空。已存在的同名分组会保留。以后可在「编辑」中改名或解散分组。','从「···」打开帮助中心，可按模块查看用法或重看快速指南。']
 ]
 if(first)steps.unshift(['以前用过 Pane 吗？','用过可以从旧版继续，先查看可继承的内容，再决定是否导入。','第一次用可以开始快速指南，也可以跳过。以后从「···」打开帮助中心。'])
 let index=0,saving=false
 const existing=new Set((state.groups||[]).map(g=>g.name))
 choices.replaceChildren()
 for(const name of state.templates||[]){
   const label=element('label'),box=element('input')
   box.type='checkbox';box.value=name;box.disabled=existing.has(name)
   label.append(box,name+(box.disabled?'（已有）':''))
   choices.append(label)
 }
 function draw(){
   const [title,body,tip]=steps[index]
   const welcome=first&&index===0
   $('guideCount').textContent=welcome?'欢迎使用 Pane':'快速指南 · '+(index+1-Number(first))+' / '+(steps.length-Number(first))
   $('guideTitle').textContent=title
   $('guideBody').textContent=body
   $('guideTip').textContent=tip
   $('guidePrevious').hidden=index!==0
   choices.hidden=index!==steps.length-1
   next.textContent=welcome?'开始快速指南':choices.hidden?'下一步':'完成'
   back.disabled=index===0
   $('guideError').textContent=''
   dialog.scrollTop=0
 }
 async function finish(status,previous=false){
   if(saving)return
   saving=true
   const names=status==='completed'?[...choices.querySelectorAll('input:checked')].map(box=>box.value):[]
   try{
     const result=await api.finishGuide(status,names)
     state.groups=result.groups
     dialog.close()
     paint()
     if(result.added)note('已添加 '+result.added+' 个分组')
     if(first&&localStorage.getItem('dock')!=='off')api.dock(true)
     if(previous)api.openControl('previous')
   }catch(e){
     if(status!=='completed'){
       dialog.close()
       note('导览已关闭，无法保存状态')
     }else $('guideError').textContent='保存失败，请重试或跳过。'+e.message
   }finally{saving=false}
 }
 back.onclick=()=>{if(index&&!saving){index--;draw()}}
 next.onclick=()=>{
   if(saving)return
   if(index===steps.length-1)return finish('completed')
   index++;draw()
 }
 $('guidePrevious').onclick=()=>finish('skipped',true)
 $('guideSkip').onclick=()=>finish('skipped')
 $('guideClose').onclick=()=>finish('closed')
 dialog.oncancel=e=>{e.preventDefault();finish('closed')}
 draw()
 dialog.showModal()
 next.focus()
}
$('replayGuide').onclick=()=>{
 const menu=$('moreActions')
 if(menu.matches?.(':popover-open'))menu.hidePopover()
 $('helpQuery').value=''
 $('helpQuery').oninput()
 $('helpHub').showModal()
}
$('helpQuery').oninput=()=>{
 const query=$('helpQuery').value.trim().toLowerCase()
 let count=0
 for(const part of $('helpHub').querySelectorAll?.('details')||[]){
   part.hidden=!!query&&!part.textContent.toLowerCase().includes(query)
   if(!part.hidden)count++
   part.open=!!query&&!part.hidden
 }
 $('helpEmpty').hidden=!!count||!query
 $('helpHub').scrollTop=0
}
for(const [id,action] of Object.entries({helpFiles:'files',helpNote:'quickNote',helpUsage:'openQuota',
 helpInbox:'sourceSettings',helpAgent:'openAgent',helpSettings:'settings'})){
 $(id).onclick=()=>{
   if(busy)return
   $('helpHub').close()
   if(action==='quickNote')$('files').click()
   $(action).click()
 }
}
$('closeHelp').onclick=()=>$('helpHub').close()
$('quickGuide').onclick=()=>{$('helpHub').close();openGuide()}
$('helpPrevious').onclick=()=>{$('helpHub').close();api.openControl('previous')}
const firstLoad=run(api.list)
api.welcome(()=>firstLoad.then(()=>openGuide(true)))
