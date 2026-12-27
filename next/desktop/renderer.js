'use strict'
const api=window.pane,$=id=>document.getElementById(id)
const name=p=>p.split(/[\\/]/).filter(Boolean).pop()||p
const size=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB'
const labels={done:'已复制',failed:'失败',sending:'中断待核对',ready:'待发送'}
let state={rows:[],pins:[]},busy=false,target=localStorage.getItem('target'),classic=localStorage.getItem('mode')==='classic'
let applications=localStorage.getItem('section')!=='files'
function section(value){
 applications=value
 localStorage.setItem('section',value?'apps':'files')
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
function appIcon(a){
 const tile=element('span',a.name.slice(0,1).toUpperCase(),'appIcon')
 const key=a.id+'|'+a.exe
 let entry=iconCache.get(key)
 if(!entry||entry.retryAt<=Date.now()){
   entry={request:api.icon(a.id).catch(()=>null),retryAt:Infinity}
   iconCache.set(key,entry)
 }
 entry.request.then(src=>{
   if(iconCache.get(key)!==entry||!tile.isConnected)return
   const failed=()=>{if(entry.retryAt===Infinity)entry.retryAt=Date.now()+5000}
   if(!src?.startsWith('data:image/png'))return failed()
   const img=element('img');img.draggable=false;img.alt=''
   img.onerror=failed
   img.onload=()=>{
     if(tile.isConnected&&iconCache.get(key)===entry){
       tile.replaceChildren(img);tile.classList.add('loaded')
     }
   }
   img.src=src
 })
 return tile
}
const selected=new Set()
let delay=160,importRaw='',importDock=null,previewId=0
const writable=r=>r.state==='ready'||r.state==='failed'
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
function summary(){
 const rows=state.rows.filter(r=>selected.has(r.id))
 $('count').textContent=rows.length+' / '+state.rows.length+' 项 · '+size(rows.reduce((n,r)=>n+r.bytes,0))
 $('send').disabled=busy||!target||!rows.length
 $('auditApps').disabled=busy
 $('hint').disabled=$('pick').disabled=busy;$('settings').disabled=busy;$('mode').disabled=busy
 $('send').textContent=busy?'正在处理…':!target?'先固定目的地':rows.length?'复制 '+rows.length+' 项到 '+name(target):'选择文件后复制'
 const visible=filtered().filter(writable)
 $('all').disabled=!visible.length
 $('all').textContent=visible.length&&visible.every(r=>selected.has(r.id))?'取消全选':'全选'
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
let groupFilter=Number(localStorage.getItem('paneGroup'))||0,editingGroup=0
const chosenMembers=new Set()
function groupView(){
 const filters=paneGroups.filters(state.apps,state.groups)
 const current=filters.find(g=>g.id===groupFilter)||filters[0]
 $('category').replaceChildren(...filters.map(g=>new Option(g.name+' · '+g.rows.length,String(g.id))))
 $('category').value=String(current.id)
 $('editGroup').hidden=current.id<=0
 return current.rows
}
function applyGroup(id){
 groupFilter=id;localStorage.setItem('paneGroup',String(id))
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
   label.append(box,appIcon(a),info(a.name,name(a.exe),a.exe))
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
function paint(){
 window.drawDock?.()
 document.body.classList.toggle('classic',classic)
 $('mode').textContent=classic?'玻璃版':'经典版'
 $('items').replaceChildren()
 for(const id of ['selectLine','dest','pins','send'])$(id).hidden=applications
 $('groupBar').hidden=$('imports').hidden=!applications
 $('apps').classList.toggle('solid',applications)
 $('files').classList.toggle('solid',!applications)
 $('search').placeholder=applications?'搜索名称、拼音首字母或 EXE':'搜索文件名或路径'
 $('hint').textContent=applications?'点击添加，或拖入多个快捷方式':'点击添加，或拖入文件'
 if(applications){
   const query=$('search').value.trim().toLowerCase()
   const entries=paneSearch.filter(groupView(),query)
   const details=paneSearch.details(state.apps)
   $('total').textContent=entries.length+' 个应用'
   for(const a of entries){
     const row=element('div',undefined,'row')
     const start=()=>run(()=>api.access(a.id,'launchApp'))
     const b=button('',a.name+'\n'+a.exe+'\n来源：'+a.source,start)
     b.className='target application'
     b.title+='\n右键选择 EXE 图标、自定义图片或恢复自动提取'
     b.oncontextmenu=e=>{e.preventDefault();changeAppIcon(a)}
     b.append(appIcon(a),info(a.name,details.get(a.id)||name(a.exe),b.title))
     if(!query&&!groupFilter)sortable(row,b,a)
     const star=button(a.favorite?'★':'☆',a.favorite?'取消置顶':'置顶',()=>run(()=>api.access(a.id,'favoriteApp')))
     star.className='star'
     star.setAttribute('aria-pressed',String(!!a.favorite))
     star.setAttribute('aria-label',star.title+' '+a.name)
     row.append(b,star,button('定位',a.exe,()=>run(()=>api.access(a.id,'showApp'))),button('×','仅从应用列表移除',()=>run(()=>api.access(a.id,'removeApp'))))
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
   const status=[labels[r.state],size(r.bytes),r.reason||r.availability].join(' · ')
   label.append(box,info(name(r.path),status,r.path+'\n'+r.output+'\n'+status))
   row.append(label)
   const launch=/\.(lnk|exe)$/i.test(r.path)
   const open=button(launch?'启动':'打开',r.path,()=>run(()=>api.access(r.id,'openItem')))
   open.disabled=r.availability!=='可用'
   row.append(open,button('定位','在资源管理器中显示',()=>run(()=>api.access(r.id,'locate'))))
   if(r.state==='sending')row.append(button('核对','仅清理中断记录',()=>{
     if(confirm('请先核对目标文件：'+(r.output||'尚无文件名')+'。确认后仅移除中断记录，源文件不变。'))run(()=>api.review([r.id]))
   }))
   else row.append(button('×','仅移除引用',()=>run(()=>api.remove([r.id]))))
   $('items').append(row)
 }
 $('pins').replaceChildren()
 if(!state.pins.length)$('pins').textContent='选择一个已有目录作为投递目标。'
 for(const dir of state.pins){
   const row=element('div',undefined,'row')
   const b=button('',dir,()=>{target=dir;localStorage.setItem('target',dir);paint()})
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
function chooseScan({scan,audit=false}){
 const box=$('scanBox'),filter=$('scanFilter'),dest=$('scanGroup'),all=$('scanAll')
 const query=$('scanQuery'),only=$('scanOnly')
 query.value=''
 const chosen=new Set(),rows=scan.map((r,i)=>({...r,i,keywords:[r.name,paneSearch.initials(r.name),r.source,r.exe,r.previous].join('\n').toLowerCase()}))
 dest.replaceChildren(new Option('不加入分组','0'),...(state.groups||[]).map(g=>new Option('加入 · '+g.name,g.id)))
 dest.hidden=audit
 dest.value=String(!audit&&groupFilter>0?groupFilter:0)
 $('scanTitle').textContent=audit?'失效应用检查':'导入预览'
 $('scanSave').textContent=audit?'修复所选':'确认导入'
 $('scanCancel').textContent=audit?'关闭':'取消'
 const statuses=audit?['可修复','需检查']:['新增','更新','已有','跳过']
 filter.replaceChildren(...['全部',...statuses].map(k=>new Option(k,k)))
 filter.value='全部'
 $('scanSummary').textContent=statuses.map(k=>k+' '+rows.filter(r=>r.status===k).length).join(' · ')
 if(!audit)for(const r of rows)if(!r.error&&r.status!=='已有')chosen.add(r.i)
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
   if(!visible.length)list.textContent=audit&&!rows.length?'检查完成，未发现失效程序。':'没有符合条件的快捷方式'
   for(const r of visible){
     const label=document.createElement('label'),check=document.createElement('input')
     check.type='checkbox';check.checked=chosen.has(r.i);check.disabled=!!r.error
     check.onchange=()=>{check.checked?chosen.add(r.i):chosen.delete(r.i);update()}
     const info=document.createElement('div')
     info.textContent=r.status+' · '+r.name
     if(audit)info.append(element('small','原位置：'+r.previous),element('small','来源：'+r.source))
     info.append(element('small',r.error||(audit?'新目标：':'')+r.exe))
     if(audit&&!r.error)info.append(element('small','参数：'+(r.args||'无')),element('small','工作目录：'+r.cwd))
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
async function run(fn){
 if(busy)return
 busy=true;summary();note('正在处理，请稍候…')
 try{
   let next=await fn()
   if(next?.scan){
     const choice=await chooseScan(next)
     if(!choice){await api.cancelScan(next.token);note('已取消，应用列表未更改');return}
     next=await api.commitScan(next.token,choice.ids,choice.group)
   }
   if(next?.prompt){
     const first=next
     const choice=await askConflict(first.prompt)
     next=await api.resolve(first.prompt.token,choice)
     next={...next,added:first.added,errors:first.errors.concat(next.errors)}
   }
   if(!next){note('就绪');return}
   const valid=next.pins.filter(p=>!next.disabled?.includes(p))
   const newPin=valid.find(p=>!state.pins.includes(p))
   if(next.appliedDock)window.applyDockPreferences(next.appliedDock)
   if(next.cfg){classic=next.cfg.mode==='classic';delay=next.cfg.delay}
   if(next.imported){iconCache.clear();groupFilter=next.group||0;localStorage.setItem('paneGroup',String(groupFilter));section(true)}
   else if(next.added.length||next.pins.length>state.pins.length)section(false)
   pruneIcons(next.apps||[])
   state=next
   if(!valid.includes(target)||(newPin&&!next.notice))target=newPin||valid[0]
   if(target)localStorage.setItem('target',target)
   for(const id of state.added)selected.add(id)
   for(const id of selected)if(!state.rows.some(r=>r.id===id&&writable(r)))selected.delete(id)
   const done=state.results.filter(x=>x.state==='done').length
   const errors=state.errors.concat(state.results.filter(x=>x.reason).map(x=>x.reason))
   const completed=new Set(state.results.map(r=>r.id))
   const prior=new Set(state.rows.filter(r=>!writable(r)&&!completed.has(r.id)).map(r=>r.id))
   const skipped=state.added.filter(id=>prior.has(id)).length
   note([state.notice,state.skipped?'跳过重名 '+state.skipped+' 项':'',state.results.length?'已复制 '+done+' 项':'',errors.length?'异常 '+errors.length+' 项 · '+errors[0]:'',skipped?'已处理或待核对 '+skipped+' 项':''].filter(Boolean).join(' / ')||''+(applications?'分组筛选 · 右键换图标 · ↑ ↓ 选择，回车启动':'拖到目录直接复制，拖到暂存架稍后发送。')+'')
 }catch(e){note(e.message.split("Error: ").pop())}
 finally{busy=false;paint()}
}
function dropZone(el,dir){
 el.ondragover=e=>{
   if(dragApp){e.preventDefault();e.dataTransfer.dropEffect='none';return}
   e.preventDefault();e.dataTransfer.dropEffect=busy?'none':'copy'
   if(!busy){el.classList.add('over');note(dir?'复制到 '+dir:'加入暂存架，仅保存引用')}
 }
 el.ondragleave=e=>{if(dragApp)return;if(!el.contains(e.relatedTarget)){el.classList.remove('over');if(!busy)note('松手前可按 Esc 取消')}}
 el.ondrop=e=>{
   e.preventDefault();el.classList.remove('over')
   const files=Array.from(e.dataTransfer.files)
   if(files.length)run(()=>api.drop(files,dir))
 }
}
document.ondragover=e=>e.preventDefault()
document.ondrop=e=>e.preventDefault()
dropZone($('basket'))
$('hint').onclick=$('pick').onclick=()=>run(api.pick)
$('apps').onclick=()=>{section(true);paint();note('按原名显示，启动时直接运行 EXE。')}
$('files').onclick=()=>{section(false);paint();note('拖到目录直接复制，拖到暂存架稍后发送。')}
$('auditApps').onclick=()=>run(api.auditApps)
$('desktop').onclick=()=>run(api.desktop)
$('folder').onclick=()=>run(api.folder)
$('exit').onclick=()=>api.quit()
$('pin').onclick=()=>run(api.pin)
$('reload').onclick=()=>{iconCache.clear();run(api.list)}
$('send').onclick=()=>run(()=>api.send([...selected],target))
$('all').onclick=()=>{
 const rows=filtered().filter(writable),clear=rows.every(r=>selected.has(r.id))
 for(const r of rows)if(clear)selected.delete(r.id);else selected.add(r.id)
 paint()
}
$('search').onfocus=()=>highlight(true)
$('search').onblur=()=>highlight()
$('search').oninput=()=>{cursor=0;paint();$('basket').scrollTop=0}
api.focusSearch(()=>{if(document.querySelector('dialog[open]'))return;$('search').focus();$('search').select()})
$('search').onkeydown=e=>{
 if(e.isComposing||busy)return
 if(applications&&['ArrowUp','ArrowDown'].includes(e.key)){
   e.preventDefault();cursor+=e.key==='ArrowDown'?1:-1;highlight(true)
 }
 if(e.key==='Enter'&&applications&&!e.repeat){e.preventDefault();$('items').querySelectorAll('.application')[cursor]?.click()}
 if(e.key==='Escape'){cursor=0;$('search').value='';paint();$('basket').scrollTop=0}
}
$('mode').onclick=()=>($('prefs').close(),run(()=>api.apply(JSON.stringify({...state.cfg,mode:classic?'glass':'classic'}))))
$('fold').onclick=()=>api.fold(true)
let timer
$('edge').onclick=()=>api.fold(false)
$('edge').ondragover=e=>{e.preventDefault();if(!timer)timer=setTimeout(()=>{timer=null;api.fold(false)},delay)}
$('edge').ondragleave=()=>{clearTimeout(timer);timer=null}
api.layout((folded,shortcut,bar)=>{
 $('dock').hidden=!bar
 window.dockLayout?.(bar)
 $('edge').hidden=!folded;document.querySelector('main').hidden=folded||bar
 $('help').textContent='重名先询问 · '+(shortcut?shortcut+' 唤起':'快捷键不可用，请使用托盘')
})
function askConflict({conflicts,target}){
 const modal=$('conflict')
 $('destination').textContent=conflicts.length+' 处重名 · 复制到 '+target
 $('pairs').replaceChildren()
 const description=f=>f.path+'\n'+new Date(f.time).toLocaleString()
 for(const c of conflicts){
   $('pairs').append(element('div','先前文件\n'+description(c.other)+'\n\n待复制文件\n'+description(c.current)))
 }
 return new Promise(resolve=>{
   modal.onclose=()=>resolve(modal.returnValue||'cancel')
   modal.returnValue=''
   for(const id of ['keep','skip','cancel'])$(id).onclick=()=>modal.close(id)
   modal.showModal()
 })
}
$('settings').onclick=()=>{
 $('delay').value=String(delay)
 $('include').checked=false
 $('preview').hidden=true
 $('feedback').textContent=''
 $('undo').disabled=!state.hasBackup
 $('prefs').showModal()
}
$('close').onclick=()=>$('prefs').close()
$('prefs').onclose=()=>{previewId++;importDock=null;importRaw='';$('preview').hidden=true}
$('save').onclick=()=>{
 $('prefs').close()
 run(()=>api.apply(JSON.stringify({...state.cfg,delay:Number($('delay').value)})))
}
$('export').onclick=async()=>{
 try{
   const cfg={...state.cfg,dock:window.dockPreferences()}
   if($('include').checked)cfg.pins=state.pins
   $('feedback').textContent=await api.export(JSON.stringify(cfg))?'已导出配置':'已取消'
 }catch(e){$('feedback').textContent=e.message.includes('EEXIST')?'文件已存在，请使用新名称':e.message}
}
$('import').onclick=()=>{$('file').value='';$('file').click()}
$('file').onchange=async()=>{
 const id=++previewId
 importDock=null
 importRaw=''
 $('preview').hidden=true
 const file=$('file').files[0]
 if(!file)return
 try{
   if(file.size>65536)throw Error('配置超过 64 KB')
   const raw=await file.text()
   const {cfg,paths}=await api.preview(raw)
   if(id!==previewId)return
   importRaw=raw
   importDock=cfg.dock||null
   $('dockOnly').hidden=!importDock
   const d=cfg.dock
   const theme={crystal:'清透玻璃',smoke:'烟灰玻璃',onyx:'曜石',pearl:'珍珠',jade:'青玉',violet:'暮紫'}
   const summary=d?['Dock · '+theme[d.skin]+' · '+d.size+' px · '+(['crystal','smoke'].includes(d.skin)?'透明度 '+(100-d.alpha)+'% · 模糊 '+(d.blur??52)+'%':'不透明度 '+d.alpha+'%'),
     '滚动 '+d.speed/100+'× · 惯性 '+d.inertia+'% · '+(d.snap?'自动对齐':'自由滚动'),
     d.auto?'自动隐藏':'常驻显示']:['保留本机 Dock 设置']
   $('diff').textContent=[cfg.mode==='classic'?'经典版':'玻璃版',cfg.delay+' 毫秒',...summary,...paths.map(p=>p.status+' · '+p.path)].join('\n')
   $('preview').hidden=false
   $('feedback').textContent=''
 }catch(e){if(id===previewId)$('feedback').textContent='未导入 · '+e.message}
}
function applyPreview(onlyDock){
 if(busy||!importRaw||(onlyDock&&!importDock))return
 const raw=onlyDock?JSON.stringify({schemaVersion:1,mode:state.cfg.mode,delay:state.cfg.delay,dock:importDock}):importRaw
 $('prefs').close()
 run(()=>api.apply(raw,window.dockPreferences()))
}
$('apply').onclick=()=>applyPreview(false)
$('dockOnly').onclick=()=>applyPreview(true)
$('undo').onclick=()=>{
 if(confirm('撤销上次配置变更？仅在上次导入改变了固定目录时恢复目录列表。文件及暂存引用不受影响。')){
   $('prefs').close();run(()=>api.restore(window.dockPreferences()))
 }
}
run(()=>api.list(classic?'classic':'glass'))
