'use strict'
const $=id=>document.getElementById(id)
const pages=[
 ['look','外观','果冻玻璃 · 调整 Pane 和 Dock 的通透程度。','M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18 M12 3v18 M15 7v10 M18 10v4','果冻玻璃 透明 模糊 磨砂 主题 深色 浅色 跟随系统 配色'],
 ['dock','Dock','调整程序坞的图标、滚动和自动隐藏。','M3 6h18v12H3z M7 10v4 M12 10v4 M17 10v4','程序坞 图标 大小 惯性 滚动 自动隐藏'],
 ['pane','Pane','调整侧栏收起后的线段与唤起方式。','M3 4h18v16H3z M14 4v16 M17 9v6','侧栏 线段 悬浮 吸附 快捷键 收起 延迟 文件入口 选择文件 发送到 右键 暂存架 摇晃 摇动'],
 ['service','消息与服务','管理消息来源，打开本机服务面板。','M4 17h16l-2-3V9a6 6 0 0 0-12 0v5z M10 20h4','消息 邮箱 通知 额度 AI Codex 精选内置插件 工具 逐行去重 JSON 校验与排版 JSON 格式化'],
 ['tune','AI 辅助配置','根据你的使用习惯调整外观和操作方式。','M4 6h16 M4 12h16 M4 18h16 M8 4v4 M15 10v4 M10 16v4','调校 提示词 复制 问答 个性化 配置 偏好'],
 ['access','AI 接口','管理本机 MCP 连接。此页更改立即生效。','M9 3v5M15 3v5M5 8h14v3a7 7 0 0 1-14 0z M12 18v3','MCP 权限 密钥 调用记录 客户端'],
 ['quick','快捷操作','选择操作，或在左上角输入命令。','M4 6l6 6-6 6 M12 18h8','命令'],
 ['backup','配置与备份','导入、导出或撤销最近一次配置变更。','M4 12a8 8 0 1 0 2-5L3 10 M3 5v5h5 M12 8v5l3 2','导入 导出 撤销 JSON 恢复 升级预览 迁移 继承 PaneData']
]
const shortcuts=[
 ['检查 GitHub 更新','update','checkUpdate','版本 稳定 预览 Releases'],
 ['软件','apps','apps','应用列表'],['文件','files','files','暂存架'],['信息中心','inbox','openInbox'],['通知与邮箱','mail','sourceSettings'],
 ['添加软件','add','add','添加应用'],['添加文件','file','file'],['新建分组','group','newGroup'],['导入桌面','desktop','desktop'],
 ['导入文件夹','folder','folder'],['系统入口','system','systemEntries'],['商店应用','store','storeEntries'],['检查失效','audit','auditApps'],
 ['固定目的地','pin','pin'],['刷新列表','reload','reload'],['AI 用量与费用','quota','openQuota','Codex 额度 订阅 账单 API 费用 续费'],['AI 互联中心','a2a','openAgent','本机 A2A 智能体 转发 交替'],
 ['显示或隐藏 Dock','dock','showDock','打开 Dock 关闭 Dock'],['收起 Pane','fold','fold']
]
let state,dirty=false,waiting=false,current='look',raw='',preview
const numeric=['size','speed','inertia','delay','length','blur','alpha']
const toggles=['auto','snap','edgeAuto','edgeSnap']
function status(msg,error=false){$('status').textContent=msg;$('status').classList.toggle('error',error)}
function buttons(){
 for(const id of ['save','cancel'])$(id).disabled=!dirty||waiting
 $('hotkeyChoice').disabled=$('setHotkey').disabled=waiting||dirty||!state?.binding
 $('undo').disabled=waiting||dirty||!state?.backup
 $('edgeHistory').hidden=!state?.previousEdge
 $('stagePreviousEdge').disabled=waiting||dirty||!state?.previousEdge
 $('reload').disabled=waiting
 for(const id of ['inspectUpgrade','findPrevious','repeatUpgrade','inspectPrevious','previousList'])$(id).disabled=waiting
 $('undoGroups').disabled=waiting
 $('stageDock').disabled=$('stagePane').disabled=waiting||dirty||!state
 $('importWeb').disabled=waiting||!$('webChoices').querySelector(':checked')
 const count=$('groupChoices').querySelectorAll(':checked').length
 $('importGroups').disabled=waiting||!count
 $('importGroups').textContent=count?'导入所选 '+count+' 个分组…':'导入所选分组…'
 $('importShelf').disabled=waiting||!$('shelfChoices').querySelector(':checked')
 $('importFavorites').disabled=waiting||!$('favoriteChoices').querySelector(':checked')
 $('importApps').disabled=waiting||!$('upgradeChoices').querySelector(':checked')
}
async function send(op,value){
 if(waiting)return
 waiting=true;buttons()
 try{
   const result=await window.control.invoke(op,value)
   if(result?.error)throw Error(result.error)
   return result
 }catch(e){status(e.message,true)}
 finally{waiting=false;buttons()}
}
function show(page){
 current=page
 const info=pages.find(p=>p[0]===page)||['','搜索结果','选择设置或执行快捷操作。']
 $('heading').textContent=info[1];$('subtitle').textContent=info[2]
 for(const section of document.querySelectorAll('article'))section.hidden=section.id!==page
 for(const b of $('sections').children)b.setAttribute('aria-pressed',String(b.dataset.id===page))
 $(page).scrollTop=0
 window.showAccess?.(page)
 if(page!=='service')window.clearTools?.()
}
function navigate(id){$('query').value='';show(id)}
for(const [id,label,_,d] of pages){
 const b=document.createElement('button')
 b.dataset.id=id
 b.innerHTML='<svg viewBox="0 0 24 24"><path d="'+d+'"/></svg>'
 b.append(label);b.onclick=()=>navigate(id);$('sections').append(b)
}
function entry(title,key,fn){
 const b=document.createElement('button'),tag=document.createElement('code')
 b.className='entry';b.textContent=title;tag.textContent=key;b.append(tag);b.onclick=fn;return b
}
async function go(action){
 if(dirty){status('请先保存或还原更改',true);return}
 if(await send('go',action))navigate('quick')
}
for(const b of document.querySelectorAll('[data-go]'))b.onclick=()=>go(b.dataset.go)
for(const [label,key,action] of shortcuts)$('shortcuts').append(entry(label,'/'+key,()=>go(action)))
$('query').oninput=()=>{
 const text=$('query').value.trim().toLowerCase()
 if(!text){show('look');return}
 const root=$('results');root.replaceChildren()
 if(!text.startsWith('/'))for(const [id,label,,,keywords] of pages){
   if((label+keywords).toLowerCase().includes(text))root.append(entry(label,'设置',()=>navigate(id)))
 }
 for(const [label,key,action,keywords=''] of shortcuts){
   if((label+' /'+key+' '+keywords).toLowerCase().includes(text))root.append(entry(label,'/'+key,()=>go(action)))
 }
 if('api 成本试算 api成本试算 token 单价'.includes(text))root.append(entry('API 成本试算','内置工具',()=>navigate('service')))
 if(!root.children.length)root.textContent='没有匹配的项目'
 show('results')
}
$('query').onkeydown=e=>{
 if(e.isComposing)return
 if(e.key==='Enter'&&current==='results')$('results').firstElementChild?.click()
 if(e.key==='Escape')navigate('look')
}
function update(){
 $('edgeAuto').disabled=!$('edgeSnap').checked
 const val=id=>Number($(id).value)
 for(const key of ['alpha','blur','size','speed','inertia']){
   $(key).nextElementSibling.textContent=key==='size'?val(key)+' px':key==='speed'?(val(key)/100).toFixed(1)+'×':val(key)+'%'
 }
 const css=$('glass').style
 css.setProperty('--size',val('size')*.8+'px')
 css.setProperty('--blur',val('blur')*.32+'px')
 css.setProperty('--frost',val('blur')*.3+'%')
 css.setProperty('--fill',(100-val('alpha'))+'%')
 buttons()
}
function showBinding(binding,fallback){
 $('hotkeyRow').hidden=!binding
 if(binding)$('hotkeyChoice').value=binding.choice
 $('hotkey').textContent=binding?binding.active||(binding.choice==='off'?'仅用托盘':'未注册 · 请用托盘'):fallback
}
$('setHotkey').onclick=async()=>{
 if(waiting||dirty||!state?.binding)return
 const result=await send('hotkey',$('hotkeyChoice').value)
 if(result){
   state.binding=result
   status(result.active?'已应用 '+result.active:'已关闭全局快捷键，请从托盘唤起。')
 }
 showBinding(state.binding)
}
function shakeEntry(binding){
 $('shake').checked=!!binding?.enabled
 $('shake').disabled=!binding||(!binding.enabled&&!binding.available)
}
$('shake').onchange=async()=>{
 if(!state)return
 $('shake').disabled=true
 const result=await send('shake',$('shake').checked)
 if(result){state.shake=result;status(result.enabled?'摇动展开已开启':'摇动展开已关闭')}
 shakeEntry(state.shake)
}
function explorerEntry(binding){
 $('sendTo').checked=!!binding?.enabled
 $('sendTo').disabled=!binding||!!binding.blocked
 $('sendToHint').textContent=binding?.blocked?'发送到目录不可用或同名入口属于其他版本，未修改。':'Windows 11 可先点「显示更多选项」。只暂存引用。关闭时将本版入口移入回收站。'
}
$('sendTo').onchange=async()=>{
 if(!state)return
 $('sendTo').disabled=true
 const result=await send('sendTo',$('sendTo').checked)
 if(result){state.sendTo=result;status(result.enabled?'已添加发送到入口':'已移除发送到入口')}
 explorerEntry(state.sendTo)
}
function fileEntry(binding){
 $('fileKey').checked=!!binding?.enabled
 $('fileKey').disabled=!binding
 $('fileKeyHint').textContent=binding?.enabled&&!binding.active?'文件快捷键被占用，当前不可用。关闭再开启可重试。':'更改立即生效。快捷键只暂存引用，手动拖入始终可用。'
 $('fileEdge').checked=localStorage.getItem('fileEdge')!=='off'
}
$('fileKey').onchange=async()=>{
 if(!state)return
 $('fileKey').disabled=true
 const result=await send('fileKey',$('fileKey').checked)
 if(result){state.fileKey=result;status(result.active?'文件快捷键已启用':'文件快捷键已关闭')}
 fileEntry(state.fileKey)
}
$('fileEdge').onchange=()=>{
 try{localStorage.setItem('fileEdge',$('fileEdge').checked?'on':'off')}
 catch{$('fileEdge').checked=!$('fileEdge').checked;status('无法保存侧栏拖入设置',true)}
}
function opticsUI(prefs){
 const linked=prefs?.alpha==null
 $('theme').value=prefs?.theme||'light'
 $('linked').checked=linked
 $('paneAlphaLine').hidden=$('paneBlurLine').hidden=linked
 $('paneAlpha').value=linked?$('alpha').value:100-prefs.alpha
 $('paneBlur').value=linked?$('blur').value:prefs.blur
 for(const id of ['paneAlpha','paneBlur'])$(id).oninput()
}
for(const id of ['paneAlpha','paneBlur'])$(id).oninput=()=>{$(id).nextElementSibling.textContent=$(id).value+'%'}
for(const id of ['theme','linked','paneAlpha','paneBlur'])$(id).onchange=async()=>{
 if(!state)return
 const linked=$('linked').checked
 const result=await send('optics',{theme:$('theme').value,alpha:linked?null:100-Number($('paneAlpha').value),blur:linked?null:Number($('paneBlur').value)})
 if(result){state.optics=result;status(dirty?'配色已保存，其他更改尚未保存':'外观已保存')}
 opticsUI(state.optics)
}
function populate(s,msg){
 resetReview();$('undoTune').hidden=true
 state=s;dirty=false;window.control.editing(false)
 const d=s.dock
 for(const [k,v] of Object.entries({...d,blur:d.blur??52,alpha:100-d.alpha,delay:s.delay,length:s.edge.size,edgeAuto:s.edge.auto,edgeSnap:s.edge.snap})){
   if(numeric.includes(k))$(k).value=v
   if(toggles.includes(k))$(k).checked=v
 }
 shakeEntry(s.shake)
 explorerEntry(s.sendTo)
 fileEntry(s.fileKey)
 opticsUI(s.optics)
 showBinding(s.binding,s.shortcut)
 $('release').textContent='Pane Next · '+s.release
 $('preview').hidden=true;raw=''
 update();status(msg||('已连接 · '+s.apps+' 个应用 · '+s.files+' 个暂存文件'))
}
function draft(){
 const dock={...state.dock,skin:'crystal',dark:'crystal'}
 for(const k of ['size','speed','inertia','blur','alpha'])dock[k]=Number($(k).value)
 dock.alpha=100-dock.alpha
 for(const k of ['snap','auto'])dock[k]=$(k).checked
 return {dock,mode:'glass',delay:Number($('delay').value),edge:{size:Number($('length').value),snap:$('edgeSnap').checked,auto:$('edgeAuto').checked}}
}
for(const id of [...numeric,...toggles])$(id).oninput=()=>{
 if(!dirty)window.control.editing(true)
 resetReview();dirty=true;update();status('有未保存的更改')
}
async function load(op='read',value,msg){
 const s=await send(op,value)
 if(s)populate(s,msg)
}
$('save').onclick=()=>load('save',draft(),'更改已保存')
$('cancel').onclick=()=>populate(state,'已还原未保存的更改')
$('reload').onclick=()=>{if(!dirty||confirm('放弃未保存的更改并重新载入？'))load()}
let upgradeRevision,shelfRevision,oldPane,oldDock
$('stageDock').onclick=()=>{
 if(!oldDock||waiting||dirty||!state)return
 for(const k of ['size','speed','inertia','blur'])if(oldDock[k]!==undefined)$(k).value=String(oldDock[k])
 $('alpha').value=String(100-oldDock.alpha)
 for(const k of ['auto','snap'])$(k).checked=oldDock[k]
 $('size').oninput()
 navigate('dock')
 status('已填入 Dock 和外观草稿。保存后生效，位置、分组和显示器不变。')
}
function fillEdge(edge){
 $('length').value=String(edge.size)
 $('edgeSnap').checked=edge.snap
 $('edgeAuto').checked=edge.auto
}
$('stagePreviousEdge').onclick=()=>{
 if(waiting||dirty||!state?.previousEdge)return
 fillEdge(state.previousEdge)
 $('length').oninput()
 status('已取回上次侧栏设置，保存后生效。')
}
$('stagePane').onclick=()=>{
 if(!oldPane||waiting||dirty||!state)return
 const {edge,delay}=oldPane
 if(edge)fillEdge(edge)
 if(delay)$('delay').value=String(delay)
 $('length').oninput()
 navigate('pane')
 status('旧版设置已填入，确认后保存，或取消还原。位置和显示器保持本机设置。')
}
const migrationKinds=[
 ['应用','upgradeChoices','upgradeApps'],['分组','groupChoices','upgradeGroups'],
 ['星标','favoriteChoices','upgradeFavorites'],['网页','webChoices','upgradeWeb'],
 ['暂存和目录','shelfChoices','upgradeShelf'],['侧栏设置',null,'stagePane'],['Dock',null,'stageDock']
]
function overview(result){
 $('migrationSource').textContent='可继承内容 · '+result.sourceLabel
 const links=$('migrationLinks')
 for(const [label,root,id] of migrationKinds){
   const section=$(id)
   if(section.hidden)continue
   const link=document.createElement('button')
   link.textContent=label+(root?' '+$(root).childElementCount:' · 草稿')
   link.dataset.root=root||''
   link.setAttribute('aria-controls',id)
   link.onclick=()=>{
     const target=root?section.querySelector('h2'):section
     target.scrollIntoView({block:'start'})
     target.focus({preventScroll:true})
   }
   links.append(link)
 }
 $('migration').hidden=false
 migrationSelection()
}
function migrationSelection(){
 const links=$('migrationLinks')
 const active=migrationKinds.find(([,root])=>root&&$(root).querySelector(':checked'))
 for(const link of links.children)link.setAttribute('aria-pressed',String(!!active&&link.dataset.root===active[1]))
 $('resetChoices').hidden=!active
 $('migrationHint').textContent=active?'已选'+active[0]+' '+$(active[1]).querySelectorAll(':checked').length+' 项。切换类别请先取消勾选。':
   links.childElementCount?'点击类别查看明细。确认导入前会备份本机库。':'没有可新增的内容，请查看下方冲突或缺失说明。'
}
$('resetChoices').onclick=()=>{
 for(const [,root] of migrationKinds)if(root)for(const box of $(root).querySelectorAll(':checked'))box.checked=false
 migrationSelection();buttons()
}
function clearUpgrade(){
 $('undoGroups').hidden=true
 $('migration').hidden=true
 $('migrationLinks').replaceChildren()
 oldPane=null;$('stagePane').hidden=true
 oldDock=null;$('stageDock').hidden=true
 shelfRevision=upgradeRevision=null
 $('groupChoices').replaceChildren()
 $('upgradeGroups').hidden=$('upgradeApps').hidden=$('upgradeFavorites').hidden=true
 $('upgradeWeb').hidden=true;$('webChoices').replaceChildren()
 $('upgradeShelf').hidden=true
 $('shelfChoices').replaceChildren()
 $('upgradeChoices').replaceChildren()
 $('favoriteChoices').replaceChildren()
}
function showChoices(entries,root,section){
 const container=$(section)
 if(!container.querySelector('h2')){
   const title=document.createElement('h2')
   title.tabIndex=-1
   title.textContent=migrationKinds.find(k=>k[1]===root)[0]
   container.prepend(title)
 }
 for(const r of entries){
   const label=document.createElement('label'),box=document.createElement('input')
   box.type='checkbox'
   box.value=r.id
   const text=document.createElement('span')
   text.textContent=r.groupLabel??(r.url?r.title+' · '+r.url:r.path?(r.pin?'固定目录 · ':'暂存文件 · ')+r.path:r.name+' · '+r.kind+' · '+r.source+(r.kind==='lnk'?' → '+r.exe:''))
   label.append(text,box)
   $(root).append(label)
 }
 $(section).hidden=false
 buttons()
}
$('groupChoices').onchange=$('webChoices').onchange=$('shelfChoices').onchange=$('upgradeChoices').onchange=$('favoriteChoices').onchange=e=>{
 const other=migrationKinds.find(([,root])=>root&&root!==e.currentTarget.id&&$(root).querySelector(':checked'))
 if(other&&e.target.checked){
   e.target.checked=false
   $('migration').scrollIntoView({block:'start'})
   $('resetChoices').focus({preventScroll:true})
   status('当前已选'+other[0]+'。请先完成该类导入，或取消勾选后再切换。')
 }else status('只读预览，尚未导入。')
 migrationSelection();buttons()
}
for(const op of ['importApps','importGroups','importFavorites','importShelf','importWeb'])$(op).onclick=()=>applyUpgrade(op)
async function applyUpgrade(op){
 const web=op==='importWeb',refs=op==='importShelf',revision=refs?shelfRevision:upgradeRevision
 if(!revision||waiting)return
 const apps=op==='importApps',stars=op==='importFavorites'
 const groups=op==='importGroups'
 const root=$(groups?'groupChoices':web?'webChoices':refs?'shelfChoices':stars?'favoriteChoices':'upgradeChoices')
 const ids=Array.from(root.querySelectorAll(':checked'),el=>groups?el.value:Number(el.value))
 if(!ids.length)return
 clearUpgrade()
 const result=await send(op,groups?{revision,names:ids}:{revision,ids})
 const out=$('upgradeReport')
 if(!result){out.hidden=true;return}
 if(result.canceled){out.hidden=true;return status('已取消导入，未更改数据')}
 if(web){
   out.textContent='已新增 '+result.added+' 个网页收藏。备份位于当前 PaneData 下的 '+result.backup
   status('网页收藏导入完成')
   return
 }
 if(refs){
   out.textContent=['已追加暂存文件 '+result.files+' 个，固定目录 '+result.pins+' 个。跳过 '+result.skipped.length+' 条。',
     ...(result.backup?['备份位于当前 PaneData 下的 '+result.backup]:[]),...result.skipped].join('\n')
   status(result.backup?'暂存引用导入完成，请核对投递目标':'没有可导入的有效引用')
   return
 }
 const changes=stars?' 个星标。已保留原有收藏和排序值。':apps?' 个应用，跳过失效或变更路径 '+result.skipped.length+' 个。'+(result.skipped.length?'未导入：'+result.skipped.join('、')+'。':'')+'已按旧版顺序追加。请重新预览旧版 PaneData，再按需导入分组、收藏或暂存引用。':' 个分组。'
 out.textContent='已新增 '+result.added+changes+'备份位于当前 PaneData 下的 '+result.backup+'。如未显示，请刷新应用列表。'
 if(groups&&result.canUndo){
   $('undoGroups').hidden=false
   out.textContent+=' 重新预览或关闭设置前可撤销本次导入。'
   $('undoGroups').scrollIntoView({block:'nearest'})
 }
 status(stars?'收藏补齐完成':apps?'应用导入完成':'分组导入完成')
}
$('undoGroups').onclick=async()=>{
 if(waiting||$('undoGroups').hidden)return
 const result=await send('undoGroups')
 if(!result)return
 if(result.canceled)return status('已取消撤销，保留导入的分组')
 $('undoGroups').hidden=true
 $('upgradeReport').textContent='已撤销 '+result.removed+' 个分组，应用保留。撤销前备份位于当前 PaneData 下的 '+result.backup
 status('已撤销本次分组导入')
}
$('findPrevious').onclick=()=>findPrevious(false)
async function findPrevious(fromGuide){
 if(waiting)return
 if(fromGuide)status('正在查找可用旧版本…')
 $('previousRow').hidden=true
 const result=await send('previousVersions')
 if(!result)return
 const list=$('previousList')
 const summaries=result.summaries||[]
 const recommended=summaries.find(v=>v.apps>0)||summaries.find(v=>v.groups||v.items||v.pins||v.bookmarks)||summaries.find(v=>v.dock)
 list.replaceChildren(...result.versions.map(name=>{
   const v=summaries.find(item=>item.name===name)
   const label=!v||v.unavailable?'无法统计':v.apps+v.groups+v.items+v.pins+(v.bookmarks||0)===0?(v.dock?'仅 Dock 设置':'空库'):
     v.apps+' 应用 · '+v.groups+' 组 · '+v.items+' 暂存 · '+v.pins+' 目录'+(v.bookmarks?' · '+v.bookmarks+' 网页':'')
   return new Option((name.startsWith('0.2.')?'安装版 ':'')+name+'  ·  '+label,name)
 }))
 if(recommended)list.value=recommended.name
 $('previousRow').hidden=!list.length
 status(list.length?'优先选中最近有应用的版本。数量含待核对项，实际可导入内容以只读预览为准。':'未找到同级旧版数据，可手动选择目录')
 if(!fromGuide||current!=='backup'||dirty)return
 if(!recommended){
   if(list.length)status('旧版本为空或无法统计，请退出旧版后选择要预览的目录。')
   $('inspectUpgrade').focus()
   return
 }
 status('正在只读预览 '+recommended.name+'，不会自动导入。')
 await inspectSource(recommended.name)
 if(!$('upgradeReport').hidden)status('正在预览 '+recommended.name+'，尚未导入。可切换版本，或勾选需要的内容。')
}
$('inspectPrevious').onclick=()=>inspectSource($('previousList').value)
$('repeatUpgrade').onclick=()=>inspectSource('repeat')
$('inspectUpgrade').onclick=()=>inspectSource()
async function inspectSource(choice){
 if(waiting)return
 $('repeatUpgrade').hidden=true
 clearUpgrade()
 const out=$('upgradeReport')
 out.hidden=true
 out.textContent=''
 const result=await send('inspectUpgrade',choice)
 if(!result)return
 if(result.canceled)return status('已取消检查')
 $('repeatUpgrade').textContent='重新预览 · '+result.sourceLabel
 $('repeatUpgrade').hidden=false
 const {apps,groups,shelf,pins}=result
 const summary=(label,item,kind)=>label+' · 旧版 '+item.total+'，本机 '+item.current+'，'+kind+' '+item.duplicate
 const lines=[]
 if(result.web?.total){
   const {entries,duplicate,invalid}=result.web
   lines.push('网页收藏 · 可选 '+entries.length+'，重复 '+duplicate+'，无效 '+invalid)
   if(entries.length){
     upgradeRevision=result.revision
     showChoices(entries,'webChoices','upgradeWeb')
   }
 }
 const opts=result.paneOptions
 if(opts?.dock){
   oldDock=opts.dock
   const d=oldDock
   lines.push('Dock · 图标 '+d.size+' px，速度 '+d.speed/100+'×，惯性 '+d.inertia+'%，透明度 '+(100-d.alpha)+'%，模糊 '+(d.blur===undefined?'沿用本机':d.blur+'%')+'，吸附'+(d.snap?'开':'关')+'，自动隐藏'+(d.auto?'开':'关'))
   $('stageDock').hidden=false
   buttons()
 }
 if(opts?.edge||opts?.delay){
   oldPane=opts
   const e=opts.edge
   if(e)lines.push('侧栏线段 '+({32:'短',40:'标准',48:'长'})[e.size]+' · 吸附'+(e.snap?'开':'关')+' · 自动收起'+(e.auto?'开':'关'))
   if(opts.delay)lines.push('拖入展开延迟 '+opts.delay+' 毫秒')
   $('stagePane').hidden=false
   buttons()
 }
 if(apps){
   lines.push(summary('应用',apps,'同来源')+'，同名不同来源 '+apps.sameName,
     '自定义排序 '+apps.sorted+'，收藏 '+apps.favorites,
     summary('分组',groups,'同名')+'，成员关系 '+groups.links+'，失效关联 '+groups.orphans)
   if(apps.legacy)lines.push('旧格式缺少部分字段，缺失项按 0 统计。')
 }else lines.push('未找到应用库')
 if(shelf){
   lines.push(summary('暂存记录',shelf,'同路径')+'，非就绪 '+shelf.review,
     summary('固定目录',pins,'同路径'))
 }else lines.push('未找到暂存库')
 lines.push('冲突统计包含旧库内部重复。未检查目标文件是否存在。')
 if(result.refs){
   const {entries,invalid,conflict,revision}=result.refs
   lines.push('引用候选 '+entries.length+'，同路径冲突 '+conflict+'，非就绪、路径或身份信息不支持 '+invalid)
   if(entries.length){
     shelfRevision=revision
     showChoices(entries,'shelfChoices','upgradeShelf')
   }
 }
 if(result.appPlan){
   const {entries,invalid,conflict}=result.appPlan
   lines.push('应用候选 '+entries.length+'，跳过同名、同来源或同目标 '+conflict+'，类型、路径或参数不支持 '+invalid)
   if(entries.length){
     upgradeRevision=result.revision
     showChoices(entries,'upgradeChoices','upgradeApps')
   }
 }
 if(result.favorites){
   const {entries,existing,unmatched}=result.favorites
   lines.push('可补齐收藏 '+entries.length+'，本机已收藏 '+existing+'，未匹配或目标不明确 '+unmatched)
   if(entries.length){
     upgradeRevision=result.revision
     showChoices(entries,'favoriteChoices','upgradeFavorites')
   }
 }
 if(result.plan){
   const {names,count,links,conflict,invalid,missing}=result.plan
   lines.push('可新增 '+count+' 个分组，关联 '+links+' 条本机成员。',
     '跳过 · 同名 '+conflict+'，名称无效 '+invalid+'，成员缺失或不唯一 '+missing)
   if(count){
     upgradeRevision=result.revision
     showChoices(names.map((name,i)=>({id:name,groupLabel:name+' · '+(result.groupSizes[i]?'可关联 '+result.groupSizes[i]+' 个应用':'将创建空组')})),'groupChoices','upgradeGroups')
   }
 }
 overview(result)
 out.textContent=lines.join('\n')
 out.hidden=false
 status('只读检查完成，未导入数据')
}
$('export').onclick=async()=>{
 if(dirty)return status('请先保存更改',true)
 const result=await send('export',$('include').checked)
 if(result)status(result.saved?'已导出配置':'已取消导出')
}
$('undo').onclick=()=>{if(!dirty&&confirm('撤销上次 Dock、拖入延迟或固定目录变更？无关目录会保留。侧栏设置可在 Pane 页面单独取回。'))load('undo',null,'已撤销')}
$('load').onclick=()=>{$('file').value='';$('file').click()}
$('file').onchange=async()=>{
 $('preview').hidden=true
 const f=$('file').files[0]
 if(!f)return
 if(f.size>65536)return status('配置超过 64 KB',true)
 try{
   raw=await f.text()
   preview=await send('preview',raw)
   if(!preview)return
   const {cfg,paths}=preview
   $('diff').textContent=['果冻玻璃','展开延迟 '+cfg.delay+' 毫秒',cfg.dock?'Dock 图标 '+cfg.dock.size+' px':'保留当前 Dock',...paths.map(p=>p.status+' · '+p.path)].join('\n')
   $('dockOnly').hidden=!cfg.dock;$('preview').hidden=false
 }catch{status('配置文件读取失败',true)}
}
function apply(only){
 if(dirty)return status('请先保存或还原更改',true)
 if(raw&&preview)load('import',only?JSON.stringify({schemaVersion:1,mode:state.mode,delay:state.delay,dock:preview.cfg.dock}):raw,'已导入')
}
$('apply').onclick=()=>apply(false)
$('dockOnly').onclick=()=>apply(true)
$('quit').onclick=()=>{if(!dirty||confirm('放弃更改并退出 Pane？'))send('quit')}
document.addEventListener('keydown',e=>{
 if(e.ctrlKey&&['k','f'].includes(e.key.toLowerCase())){e.preventDefault();$('query').select();$('query').focus()}
 if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();$('save').click()}
})
window.addEventListener('focus',()=>{if(state&&!dirty&&!waiting&&$('preview').hidden)load()})
function tunePrompt(){
 const {mode,delay,edge,dock}=draft()
 return [
   '请当我的 Pane 桌面助手设置顾问。用中文一次只问一个问题，等我回答再继续。先问我最想改善的使用场景，再按需要问 3 到 6 个问题。每题给 2 到 4 个我能想象的选项，允许自由回答或跳过。不要问技术参数，不索取截图、文件、路径、消息或账号。只生成配置，不调用工具，不执行命令。',
   '结合我的偏好询问是否常用全屏、是否误触、深浅背景和文字清晰度、图标与滚动手感、侧栏收起和唤起。回答已经明确的就跳过。未涉及的设置保留原值。若我说直接生成，就结束提问。',
   '问答结束后说明取舍，只给一个可复制的 JSON 代码块。沿用下面的全部字段及层级，不加说明字段、命令、目录、授权或注释。检查每个值满足规则。提醒我复制代码块内容，回到设置终端 → AI 辅助配置 → 粘贴 → 预览差异 → 应用配置。',
   'mode 固定为 glass。delay 为拖入文件展开延迟 160、320 或 500 毫秒。edge.size 为 32 短、40 标准、48 长。edge.auto 为侧栏自动收起，edge.snap 为贴边吸附，均为布尔值。',
   'Pane 与 Dock 使用果冻玻璃，dock.skin 和 dock.dark 均固定为 crystal。size 为 32 到 60 的偶数。alpha 为不透明度 0 到 100，数值越大越实。blur 为磨砂强度 0 到 100。两项作用于 Dock，共用时同步到 Pane。',
   'dock.speed 为 50 到 200，步长 10。inertia 为 0 到 100，步长 5。auto 为 Dock 自动隐藏，snap 为滚动后图标对齐，均为布尔值。所有数值为整数。',
   '当前配置',JSON.stringify({mode,delay,edge,dock})
 ].join('\n')
}
$('copyTune').onclick=async()=>{
 if(!state||waiting)return
 const text=tunePrompt()
 try{
   await navigator.clipboard.writeText(text)
   $('tuneMsg').textContent='已复制。粘贴到你常用的 AI 对话里，回答问题即可。'
 }catch{
   $('tuneText').value=text;$('tuneText').select()
   $('tuneMsg').textContent='剪贴板不可用，请按 Ctrl + C 复制选中的提示词。'
 }
}
$('toBackup').onclick=()=>navigate('backup')
$('toTune').onclick=()=>navigate('tune')
let reviewed=''
function resetReview(){
 reviewed=''
 $('applyTune').hidden=$('tuneDiff').hidden=true
 $('tuneDiff').textContent=''
}
$('tuneText').oninput=()=>{resetReview();$('tuneMsg').textContent='请预览后再应用。'}
$('previewTune').onclick=()=>reviewTune(false)
$('applyTune').onclick=()=>reviewTune(true)
async function reviewTune(apply){
 if(!state||waiting)return
 const msg=$('tuneMsg')
 try{
   const text=$('tuneText').value.trim().replace(/^`{3}(?:json)?\s*([\s\S]*?)\s*`{3}$/i,'$1')
   if(!text||text.length>4096)throw Error('请只粘贴 AI 返回的 JSON 配置。')
   let v
   try{v=JSON.parse(text)}catch{throw Error('无法识别 JSON，请复制完整的配置代码块。')}
   const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===keys
   if(!exact(v,'delay|dock|edge|mode')||!exact(v.edge,'auto|size|snap')||
     !exact(v.dock,'alpha|auto|blur|dark|inertia|size|skin|snap|speed')||
     ![32,40,48].includes(v.edge.size)||typeof v.edge.auto!=='boolean'||typeof v.edge.snap!=='boolean')
     throw Error('字段不匹配，请让 AI 严格按照提示词的格式重新生成。')
   const d=v.dock,valid=(n,min,max,step=1)=>Number.isInteger(n)&&n>=min&&n<=max&&n%step===0
   if(v.mode!=='glass'||![160,320,500].includes(v.delay)||d.skin!=='crystal'||d.dark!=='crystal'||
      !valid(d.size,32,60,2)||!valid(d.speed,50,200,10)||!valid(d.inertia,0,100,5)||
      !valid(d.alpha,0,100)||!valid(d.blur,0,100)||typeof d.auto!=='boolean'||typeof d.snap!=='boolean')
     throw Error('设置值超出范围，请按提示词检查。')
   if(dirty)throw Error('请先保存或还原其他更改。')
   const previous=draft()
   const key=JSON.stringify([previous,v])
   if(!apply||reviewed!==key){
     const lines=[]
     const format=x=>typeof x==='boolean'?x?'开启':'关闭':x
     function diff(a,b,labels){
       for(const [k,label] of Object.entries(labels))if(a[k]!==b[k])lines.push(label+'  '+format(a[k])+' → '+format(b[k]))
     }
     diff(previous,v,{delay:'拖入延迟 (ms)'})
     diff(previous.edge,v.edge,{size:'侧栏长度',auto:'自动收起',snap:'贴边吸附'})
     diff(previous.dock,d,{size:'图标大小',speed:'滚动速度',inertia:'惯性',alpha:'不透明度',blur:'磨砂',auto:'Dock 自动隐藏',snap:'图标对齐'})
     $('tuneDiff').textContent=lines.join('\n')||'与当前设置一致'
     $('tuneDiff').hidden=false
     $('applyTune').hidden=!lines.length
     reviewed=lines.length?key:''
     msg.textContent='尚未写入。请核对以上变化。'
     return
   }
   const s=await send('save',v)
   if(!s)throw Error('未应用。'+$('status').textContent)
   populate(s,'AI 辅助配置已应用')
   $('tuneText').value=''
   $('undoTune').hidden=false
   $('undoTune').onclick=async()=>{
     if(dirty||waiting)return status('请先还原未保存的更改',true)
     const old=await send('save',previous)
     if(old){populate(old,'已恢复应用前的设置');$('undoTune').hidden=true;msg.textContent='已恢复应用前的设置。'}
   }
   msg.textContent='已应用。可到外观、Dock 或 Pane 查看效果。'
 }catch(e){resetReview();msg.textContent=e.message}
}
window.control.changed(()=>{
 $('undoTune').hidden=true
 $('tuneMsg').textContent='AI 已直接调整设置，无需粘贴。'
 if(!dirty&&!waiting)load('read',null,'AI 已更新界面设置')
 else status('AI 已调整设置，重新载入可查看最新值。')
})
show('look')
const initialSettings=load()
window.control.previous?.(async()=>{
 await initialSettings
 if(dirty||waiting)return status('请先保存或还原设置，再从配置与备份查找旧版。',true)
 navigate('backup')
 await findPrevious(true)
})
