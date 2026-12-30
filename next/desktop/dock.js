'use strict'
;(()=>{
 const bar=$('dock'),deck=$('deck'),strip=$('launchers'),tip=$('caption')
 const rail=$('rail'),studio=$('studio'),motion=dockMotion()
 const picker=$('dockGroups'),filter=$('dockFilter')
 let activeId=Number(localStorage.getItem('dockGroup'))||0,anchors={},visibleRows=[]
 try{const saved=JSON.parse(localStorage.getItem('dockAnchors'));if(saved&&typeof saved==='object'&&!Array.isArray(saved))anchors=saved}catch{}
 const importTarget=()=>activeId>0&&(picker.hidden||!$('dockQuery').value.trim())?activeId:0
 dropZone(bar,null,importTarget)
 let noticeTimer
 window.dockFeedback=notifyImport
 function notifyImport(message,shelf=false){
   if(bar.hidden)return
   const out=$('dockNotice')
   clearTimeout(noticeTimer)
   reset()
   const label=element('span',message)
   label.title=message
   out.replaceChildren(label)
   if(shelf){
     const open=element('button','查看暂存架')
     open.onclick=()=>{
       if(busy)return
       out.hidden=true
       $('files').click()
       switchView(false,{files:true})
     }
     out.append(open)
   }
   out.hidden=false
   api.holdNotice?.(shelf)
   noticeTimer=setTimeout(()=>{out.hidden=true},shelf?4400:2400)
 }
 function addApps(){
   if(busy||drag?.moved)return
   const group=importTarget()
   if(popup())settings(false)
   reset()
   return run(async()=>{
     try{
       const result=await api.pick(group,true,true)
       if(result?.notice)notifyImport(result.notice)
       if(result?.imported&&activeId!==group){
         remember()
         activeId=group
         localStorage.setItem('dockGroup',String(group))
       }
       return result
     }catch(e){
       notifyImport(e.message.split('Error: ').pop())
       throw e
     }
   })
 }
 $('dockAdd').onclick=addApps
 const popup=()=>!studio.hidden||!picker.hidden
 window.refreshDockRegion=()=>updateRegion()
 window.closeDockPopup=()=>{if(popup())settings(false);reset()}
 function remember(){
   if(draft)return
   const index=Math.round(offset/pitch),id=visibleRows[index]?.id
   const fraction=prefs.snap?0:offset/pitch-index
   const last=anchors[activeId]
   if(id!=null&&((last?.id??last)!==id||(last?.fraction||0)!==fraction)){
     anchors[activeId]=fraction?{id,fraction}:id
     localStorage.setItem('dockAnchors',JSON.stringify(anchors))
   }
 }
 function choose(id){
   if(busy||drag)return
   remember()
   activeId=id
   localStorage.setItem('dockGroup',String(id))
   if(popup())settings(false)
   window.drawDock()
 }
 function manage(){
   if(busy)return
   settings(false)
   section(true);applyGroup(activeId)
   switchView(false,{group:activeId})
 }
 $('manageGroups').onclick=manage
 filter.onclick=()=>settings(picker.hidden,true)
 bar.addEventListener('pointerdown',e=>{
   if(!picker.hidden&&e.target===bar)settings(false)
 })
 strip.addEventListener('click',e=>{
   if(!picker.hidden){e.stopImmediatePropagation();settings(false)}
 },true)
 const query=$('dockQuery'),hits=$('dockHits')
 let selected=0,history=[]
 api.recent?.(entry=>{history=paneSearch.remember(history,entry)})
 function highlightHit(i){
   const count=hits.children.length
   if(!count)return
   selected=(i+count)%count
   Array.from(hits.children).forEach((b,j)=>b.setAttribute('aria-current',String(j===selected)))
   hits.children[selected].scrollIntoView({block:'nearest'})
 }
 function lookup(){
   const q=query.value.trim().toLowerCase()
   selected=0
   $('groupChoices').hidden=!!q
   hits.hidden=!q
   hits.replaceChildren()
   if(!q)return
   const results=paneSearch.quick(state,q,history)
   const details=results.some(h=>h.app)&&paneSearch.details(state.apps||[])
   for(const hit of results){
     const b=element('button')
     if(hit.type==='app'){
       const a=hit.app
       b.append(element('span',a.name),element('small',details.get(a.id)||a.exe||a.source),element('em','应用 · 切换或启动'))
       b.title=[a.exe,a.source].filter(Boolean).join('\n')
       b.onclick=e=>{
         if(busy)return
         settings(false)
         run(()=>api.access(a.id,e?.shiftKey?'newApp':'launchApp'))
       }
     }else{
       const label=hit.type==='file'?'暂存文件':'固定目录'
       const action=label+(hit.status?' · '+hit.status:'')+' · 架内查看'
       b.append(element('span',hit.name),element('small',hit.path),element('em',action))
       b.title=action+' · Ctrl+回车打开\n'+hit.path
       b.openDirect=()=>{
         if(busy||document.querySelector('dialog[open]'))return
         settings(false)
         run(async()=>{
           try{return await (hit.type==='dir'?api.open(hit.path):api.access(hit.id,'openItem'))}
           catch(e){notifyImport(e.message.split('Error: ').pop());throw e}
         })
       }
       b.onclick=()=>{
         if(busy||document.querySelector('dialog[open]'))return
         settings(false)
         queueShelfHit(hit)
         switchView(false,{hit})
       }
     }
     hits.append(b)
   }
   if(!hits.children.length)hits.textContent='没有匹配的应用、暂存文件或固定目录'
   else highlightHit(0)
 }
 query.oninput=lookup
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let hoverFrame=0,hoverButton=null,zoomed=new Set()
 let pitch=62,frame=0,offset=0,pointer=null
 const defaults={skin:'crystal',dark:'crystal',size:46,alpha:22,blur:52,auto:false,snap:true,speed:100,inertia:50}
 let draft=null,prefs={...defaults}
 // Loading a pre-blur profile is read-only. Fill missing fields in memory.
 let legacyRaw=null
 try{
   const raw=localStorage.getItem('dockStyle')
   if(raw!=null){
     legacyRaw=raw
     const saved=JSON.parse(raw)
     if(saved&&typeof saved==='object'&&!Array.isArray(saved)){
       for(const key of Object.keys(defaults)){
         if(typeof saved[key]===typeof defaults[key])prefs[key]=saved[key]
       }
       if(typeof saved.blur==='number')legacyRaw=null
     }
   }
 }catch{}
 function persistStyle(){
   if(legacyRaw!==null){
     const key='dockStyle.beforeBlur'
     if(localStorage.getItem(key)==null)localStorage.setItem(key,legacyRaw)
     legacyRaw=null
   }
   localStorage.setItem('dockStyle',JSON.stringify(prefs))
 }
 const profiles={bare:[0,0],airy:[12,28],frost:[32,78]}
 for(const [id,[alpha,blur]] of Object.entries(profiles)){
   $(id).onclick=()=>{Object.assign(prefs,{alpha,blur});style()}
 }
 const isGlass=()=>['crystal','smoke'].includes(prefs.skin)
 let regionFrame=0
 function updateRegion(){
   if(regionFrame||bar.hidden)return
   regionFrame=requestAnimationFrame(()=>{
     regionFrame=0
     if(bar.hidden||bar.classList.contains('asleep'))return
     const extras=[]
     for(const el of [tip,$('dockNotice'),$('inbox')]){
       if(el===$('inbox')&&!el.open)continue
       if(el.hidden||!el.getBoundingClientRect)continue
       const r=el.getBoundingClientRect()
       if(r.width&&r.height)extras.push({x:Math.floor(r.left)-5,y:Math.floor(r.top)-5,width:Math.ceil(r.width)+10,height:Math.ceil(r.height)+12})
     }
     api.dockRegion({width:deck.offsetWidth,height:deck.offsetHeight,extras,raised:!!zoomed.size,dialog:!!document.querySelector('dialog[open]:not(.fromDock)')})
   })
 }
 if(typeof MutationObserver!=='undefined'){
   const observer=new MutationObserver(updateRegion)
   for(const el of [tip,$('dockNotice')])observer.observe(el,{attributes:true,childList:true})
   observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']})
   new ResizeObserver(updateRegion).observe(deck)
 }
 function style(persist=true){
   if(!['onyx','pearl','jade','violet','crystal','smoke'].includes(prefs.skin))prefs.skin='onyx'
   if(prefs.skin!=='pearl')prefs.dark=prefs.skin
   if(!['onyx','jade','violet','crystal','smoke'].includes(prefs.dark))prefs.dark='onyx'
   $('tint').setAttribute('aria-label',prefs.skin==='pearl'?'恢复深色主题':'切换浅色主题')
   const glass=isGlass()
   $('alphaLabel').textContent=glass?'玻璃透明度':'底座不透明度'
   $('alpha').min=glass?0:25
   $('pixels').value=prefs.size;$('alpha').value=glass?100-prefs.alpha:prefs.alpha
   $('blurRow').hidden=!glass

   $('blur').value=prefs.blur??52
   prefs.blur=Number($('blur').value)
   $('blurPct').textContent=prefs.blur+'%'
   if(glass)$('tint').setAttribute('aria-label',prefs.skin==='crystal'?'切换烟灰玻璃':'切换清透玻璃')
   prefs.size=Number($('pixels').value);prefs.alpha=glass?100-Number($('alpha').value):Number($('alpha').value)
   $('speed').value=prefs.speed;$('inertia').value=prefs.inertia
   prefs.speed=Number($('speed').value);prefs.inertia=Number($('inertia').value)
   $('rate').textContent=(prefs.speed/100).toFixed(1)+'×'
   $('glide').textContent=prefs.inertia+'%'
   motion.tune(prefs.inertia)
   pitch=prefs.size+16
   prefs.snap=prefs.snap!==false
   $('snapDock').checked=prefs.snap
   prefs.auto=prefs.auto===true
   $('autoDock').checked=prefs.auto
   $('px').textContent=prefs.size+' px';$('pct').textContent=$('alpha').value+'%'
   bar.dataset.skin=prefs.skin
   window.panelGlass?.()
   bar.classList.toggle('pearl',prefs.skin==='pearl')
   bar.style.setProperty('--size',prefs.size+'px')
   bar.style.setProperty('--opacity',prefs.alpha/100)
   const edge=Math.min(1,prefs.alpha/22)
   bar.style.setProperty('--glass-edge',String(edge))
   bar.style.setProperty('--glass-fill',String(edge?prefs.alpha/100/edge:0))
   bar.style.setProperty('--frost',String(prefs.blur*.003))
   bar.style.setProperty('--glass-softness',prefs.blur*.32+'px')
   $('glassProfiles').hidden=!glass
   for(const [id,[alpha,blur]] of Object.entries(profiles)){
     $(id).setAttribute('aria-pressed',String(glass&&prefs.alpha===alpha&&prefs.blur===blur))
   }
   updateRegion()
   for(const b of [...$('finishes').children,...$('oldFinishes').children])b.setAttribute('aria-pressed',String(b.dataset.skin===prefs.skin))
   if(persist&&!draft)persistStyle()
 }
 window.dockPreferences=(saved=false)=>{
   const source=saved&&draft?draft.prefs:prefs
   return Object.fromEntries(Object.keys(defaults).map(k=>[k,source[k]]))
 }
 let peerDraft=false
 api.onDockDraft?.(v=>{peerDraft=v})
 window.hasDockDraft=()=>!!draft||peerDraft
 window.applyDockPreferences=value=>{
   prefs={...defaults,...value}
   style()
   if(!bar.hidden){reset();measure();if(!$('inbox').open)api.appearance(false,prefs.auto)}
 }
 function closeDraft(save=false){
   if(!draft)return
   const snapshot=draft
   draft=null
   api.dockDraft?.(false)
   if(!save)prefs=snapshot.prefs
   style(save)
   if(!bar.hidden){
     measure(save?undefined:snapshot.position)
     if(save)remember()
   }
 }
 function settings(open,groups=false){
   if(!open||groups)closeDraft()
   else if(!draft){
     api.dockDraft?.(true)
     draft={prefs:{...prefs},position:offset/pitch}
     studio.scrollTop=0
   }
   picker.hidden=!(groups&&open)
   filter.setAttribute('aria-expanded',String(!picker.hidden))
   studio.hidden=groups||!open
   pointer=null
   query.value='';lookup()
   if(!picker.hidden)requestAnimationFrame(()=>{if(!picker.hidden)query.focus()})
   reset()
   api.appearance(open,prefs.auto)
   updateRegion()
 }
 $('customize').onclick=e=>{
   if(e?.shiftKey||!api.openControl){settings(studio.hidden);return}
   if(popup())settings(false)
   api.openControl()
 }
 $('doneStyle').onclick=()=>{closeDraft(true);settings(false);$('customize').focus()}
 $('cancelStyle').onclick=()=>{settings(false);$('customize').focus()}
 $('resetGlass').onclick=()=>{
   const {skin,dark,alpha,blur}=defaults
   Object.assign(prefs,{skin,dark,alpha,blur})
   style()
 }
 $('defaults').onclick=()=>{prefs={...defaults};style();measure()}
 $('oldFinishes').onclick=$('finishes').onclick=e=>{
   const skin=e.target.dataset.skin
   if(!skin)return
   const glass=['crystal','smoke'].includes(skin)
   if(isGlass()!==glass)prefs.alpha=glass?22:100
   prefs.skin=skin;style()
 }
 $('pixels').oninput=e=>{prefs.size=Number(e.target.value);style();measure()}
 $('alpha').oninput=e=>{prefs.alpha=isGlass()?100-Number(e.target.value):Number(e.target.value);style()}
 $('blur').oninput=e=>{prefs.blur=Number(e.target.value);style()}
 for(const key of ['speed','inertia'])$(key).oninput=e=>{prefs[key]=Number(e.target.value);style()}
 $('snapDock').onchange=e=>{prefs.snap=e.target.checked;style();measure();remember()}
 $('autoDock').onchange=e=>{prefs.auto=e.target.checked;style()}
 api.dockReflow?.(()=>{pointer=null;reset();measure()})
 api.sleep(value=>{
   bar.classList.toggle('asleep',value)
   if(!value)updateRegion()

   reset()
 })
 window.dockLayout=visible=>{
   $('dockNotice').hidden=true
   closeDraft()
   bar.classList.remove('asleep');studio.hidden=true;picker.hidden=true;filter.setAttribute("aria-expanded","false")
   if(visible){api.appearance(false,prefs.auto);window.drawDock()}
 }
 style(false)
 let barVisible=false
 api.barVisible?.(visible=>{
   barVisible=visible
   $('showDock').setAttribute('aria-pressed',String(visible))
   $('showDock').title=visible?'隐藏 Dock，保留 Pane':'显示 Dock，与 Pane 共存'
   localStorage.setItem('dock',visible?'on':'off')
 })
 function switchView(show,route){
   if(busy||document.querySelector('dialog[open]'))return
   api.dock(show,route)
 }
 $('showDock').onclick=()=>{
   if(peerDraft){note('请先保存或取消 Dock 外观预览');return}
   switchView(!barVisible)
 }
 window.addEventListener('storage',e=>{
   if(e.key!=='dockStyle'||draft||!e.newValue)return
   try{
     const saved=JSON.parse(e.newValue)
     for(const key of Object.keys(defaults))if(typeof saved[key]===typeof defaults[key])prefs[key]=saved[key]
     style(false)
     if(!bar.hidden){reset();measure();api.appearance(false,prefs.auto)}
   }catch{}
 })
 $('panelKey').onclick=()=>switchView(false)
 $('tint').onclick=()=>{
   prefs.skin=isGlass()?(prefs.skin==='smoke'?'crystal':'smoke'):prefs.skin==='pearl'?prefs.dark:'pearl'
   style()
 }
 function clock(){
   const d=new Date(),pad=n=>String(n).padStart(2,'0')
   $('clock').textContent=pad(d.getHours())+':'+pad(d.getMinutes())
   $('clock').append(element('small',(d.getMonth()+1)+'月'+d.getDate()+'日 · 周'+'日一二三四五六'[d.getDay()]))
 }
 clock();setInterval(clock,15000)
 function reset(){
   tip.hidden=true
   if(hoverFrame)cancelAnimationFrame(hoverFrame)
   hoverFrame=0;hoverButton=null
   for(const icon of zoomed)icon.style.transform=''
   if(zoomed.size)updateRegion()
   zoomed.clear()
 }
 function showTip(b){
   if(popup()||frame||!$('dockNotice').hidden)return
   const r=b.getBoundingClientRect()
   tip.textContent=b.getAttribute('aria-label')
   tip.hidden=false
   const half=tip.offsetWidth/2+6
   tip.style.left=Math.max(half,Math.min(innerWidth-half,r.left+r.width/2))+'px'
 }
 function magnify(x){
   if(reduced.matches)return
   const bounds=rail.getBoundingClientRect()
   const left=bounds.left-offset
   const solo=strip.children.length===1
   const at=(x-left)/pitch-.5
   const first=Math.max(0,Math.ceil(at-2.7))
   const last=Math.min(strip.children.length-1,Math.floor(at+2.7))
   const next=new Set()
   for(let i=first;i<=last;i++){
     const icon=strip.children[i].firstChild
     next.add(icon)
     const center=left+(i+.5)*pitch
     const delta=center-x,dist=Math.abs(delta)
     const weight=(1+Math.cos(Math.PI*Math.min(1,dist/(pitch*1.85))))/2
     const push=prefs.size*.42*Math.sin(Math.PI*Math.min(1,dist/(pitch*2.65)))*Math.sign(delta)
     // A lone icon has no neighbours to push away. Grow about its centre;
     // allow four pixels per side towards the disabled arrows, never beyond.
     const span=bounds.right-bounds.left
     const scale=solo?1+Math.min(.42,Math.max(0,(span+8)/prefs.size-1))*weight:
       Math.min(1+.54*weight,Math.max(1,(span-4)/prefs.size))
     const half=prefs.size*scale/2
     const shift=solo||center<bounds.left||center>bounds.right?0:
       Math.max(bounds.left+half+2-center,Math.min(push,bounds.right-half-2-center))
     icon.style.transform='translate('+shift+'px,'+(-12*weight)+'px) scale('+scale+')'
   }
   for(const icon of zoomed)if(!next.has(icon))icon.style.transform=''
   if(!zoomed.size&&next.size)updateRegion()
   zoomed=next
 }
 function render(now){
   const {x,end,active}=motion.frame(now,reduced.matches)
   offset=x
   strip.style.transform='translate3d('+(-x)+'px,0,0)'
   $('dots').hidden=!end
   $('dots').style.setProperty('--progress',(end?x/end*64:0)+'px')
   $('prevPage').disabled=x===0
   $('nextPage').disabled=x===end
   const finished=frame&&!active
   frame=active?requestAnimationFrame(render):0
   if(finished){
     remember()
     if(!pointer&&!popup()&&document.activeElement?.parentElement===strip&&document.activeElement.matches(':focus-visible'))showTip(document.activeElement)
   }
   if(finished&&pointer&&!popup()){
     const b=document.elementFromPoint(pointer.x,pointer.y)?.closest('#launchers button')
     if(b){showTip(b);magnify(pointer.x)}
   }
 }
 function measure(index){
   if(bar.hidden)return
   cancelAnimationFrame(frame)
   const total=strip.children.length
   const controls=innerWidth<420?244:innerWidth<620?340:414
   const count=Math.min(total,Math.max(1,Math.floor((innerWidth-controls)/pitch)))
   rail.classList.toggle('solo',total===1)
   rail.style.width=count*pitch+'px'
   updateRegion()
   motion.size(pitch,total-count,prefs.snap)
   if(Number.isFinite(index))motion.drag(index*pitch)
   render(performance.now())
 }
 function slide(amount,snap,align=true){
   if(busy||bar.hidden)return
   if(!frame)reset()
   motion.move(amount,performance.now(),snap,align)
   if(!frame)frame=requestAnimationFrame(render)
 }
 function turn(n){slide(n*pitch,false)}
 $('prevPage').onclick=()=>turn(-1)
 $('nextPage').onclick=()=>turn(1)
 deck.addEventListener('wheel',e=>{
   e.preventDefault()
   const raw=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
   const unit=e.deltaMode===1?pitch/3:e.deltaMode===2?rail.clientWidth:1
   if(!raw||drag||popup())return
   if(e.shiftKey){
     const choices=paneGroups.filters(state.apps,state.groups).filter(g=>g.rows.length)
     const i=choices.findIndex(g=>g.id===activeId)
     if(choices.length&&performance.now()>=nextSwitch){
       nextSwitch=performance.now()+230
       const start=i<0?(raw>0?-1:0):i
       choose(choices[(start+Math.sign(raw)+choices.length)%choices.length].id)
     }
     return
   }
   pointer={x:e.clientX,y:e.clientY}
   slide(raw*unit*prefs.speed/100,true,prefs.snap)
 },{passive:false})
 let drag=null,blockClick=false,nextSwitch=0
 strip.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary||busy||popup())return
   blockClick=false
   if(strip.children.length===1)return
   drag={id:e.pointerId,start:e.clientX,x:e.clientX,time:performance.now(),velocity:0,moved:false}
 }
 function dragMove(e){
   if(!drag||drag.id!==e.pointerId)return false
   if(!drag.moved){
     if(Math.abs(e.clientX-drag.start)<6)return false
     drag.moved=blockClick=true
     strip.setPointerCapture(e.pointerId)
     rail.classList.add('dragging')
     cancelAnimationFrame(frame);frame=0;reset()
   }
   const now=performance.now(),dt=Math.max(1,now-drag.time)
   // Start each delta from the actual position, including after hitting an edge.
   const delta=drag.x-e.clientX
   const moved=motion.drag(offset+delta)-offset
   const speed=moved/Math.max(4,dt)
   const previous=drag.velocity*delta<0?0:drag.velocity
   const weight=1-Math.exp(-dt/20)
   drag.velocity=dt>70||Math.abs(moved-delta)>.01?0:previous+(speed-previous)*weight
   drag.x=e.clientX;drag.time=now
   render(now)
   return true
 }
 function finish(e){
   if(!drag||drag.id!==e.pointerId)return
   const gesture=drag;drag=null
   if(!gesture.moved)return
   rail.classList.remove('dragging')
   const velocity=e.type==='pointerup'&&!reduced.matches&&performance.now()-gesture.time<75?gesture.velocity:0
   slide(Math.max(-pitch*5,Math.min(pitch*5,velocity*prefs.inertia*2)),false,prefs.snap)
 }
 window.addEventListener('pointerup',finish,true)
 window.addEventListener('pointercancel',finish,true)
 strip.onlostpointercapture=finish
 strip.addEventListener('click',e=>{
   if(blockClick&&e.detail){e.preventDefault();e.stopImmediatePropagation();blockClick=false}
 },true)
 let navigating=false
 strip.onfocusin=e=>{
   if(drag||navigating)return
   const left=e.target.offsetLeft-offset
   if(left<0)slide(left,false)
   else if(left+pitch>rail.clientWidth)slide(left+pitch-rail.clientWidth,false)
 }
 deck.onpointerover=e=>{
   const b=e.target.closest('button')
   if(b&&strip.contains(b)&&b.contains?.(e.relatedTarget))return
   if(b&&!strip.contains(b)){reset();showTip(b)}
   else reset()
 }
 deck.onpointerleave=reset
 strip.onpointermove=e=>{
   pointer={x:e.clientX,y:e.clientY}
   if(dragMove(e)||frame||popup())return
   hoverButton=e.target.closest('button')
   if(!hoverFrame)hoverFrame=requestAnimationFrame(()=>{
     hoverFrame=0
     if(!pointer||frame||popup()||bar.hidden||drag?.moved)return
     magnify(pointer.x)
     const b=hoverButton
     if(b&&(tip.hidden||tip.textContent!==b.getAttribute("aria-label")))showTip(b)
   })
 }
 strip.onpointerleave=()=>{if(drag&&!drag.moved)drag=null;pointer=null;reset()}
 deck.onfocusin=e=>{if(e.target.matches(':focus-visible'))showTip(e.target)}
 deck.onfocusout=reset
 document.addEventListener('keydown',e=>{
   if($('inbox').open||bar.hidden||e.isComposing||e.keyCode===229)return
   if(e.key==='F5'){
     e.preventDefault()
     if(!e.repeat&&!busy&&!drag&&!popup())$('reload').click()
     return
   }
   if(e.ctrlKey&&e.key.toLowerCase()==='f'){
     e.preventDefault()
     if(picker.hidden)settings(true,true)
     else query.select()
     return
   }
   if(!picker.hidden&&e.target===query&&!hits.hidden){
     if(e.key==='ArrowDown'||e.key==='ArrowUp'){
       e.preventDefault();highlightHit(selected+(e.key==='ArrowDown'?1:-1))
     }else if(e.key==='Enter'){
       e.preventDefault()
       const chosen=hits.children[selected]
       if(!e.repeat&&chosen){
         if(e.ctrlKey&&chosen.openDirect)chosen.openDirect()
         else if(e.shiftKey&&!chosen.openDirect)chosen.onclick(e)
         else chosen.click()
       }
     }else if(e.key==='Escape'){
       e.preventDefault();query.value='';lookup()
     }
     return
   }
   if(e.repeat)return
   if(popup()){
     if(e.key==='Escape'){const trigger=picker.hidden?$('customize'):filter;settings(false);trigger.focus()}
     else if(!picker.hidden&&hits.hidden&&['ArrowUp','ArrowDown'].includes(e.key)){
       e.preventDefault()
       const buttons=[...$('groupChoices').children]
       buttons[(buttons.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus()
     }
     return
   }
   if(e.key==='Escape')switchView(false)
   if(busy||drag||e.altKey||e.ctrlKey||e.metaKey)return
   const page=Math.max(1,Math.round(rail.clientWidth/pitch))
   const buttons=Array.from(strip.children)
   const at=buttons.indexOf(document.activeElement)
   const start=at<0?Math.round(offset/pitch):at
   const targets={ArrowLeft:start-1,ArrowRight:start+1,Home:0,End:buttons.length-1,PageUp:start-page,PageDown:start+page}
   if(!Object.hasOwn(targets,e.key)||!buttons.length)return
   e.preventDefault()
   pointer=null
   const i=Math.max(0,Math.min(buttons.length-1,targets[e.key]))
   cancelAnimationFrame(frame);frame=0
   motion.drag(offset)
   navigating=true
   try{buttons[i].focus({preventScroll:true})}finally{navigating=false}
   const first=Math.round(offset/pitch)
   const shift=e.key==='PageUp'?-page:e.key==='PageDown'?page:0
   const target=Math.max(i-page+1,Math.min(first+shift,i))
   slide(target*pitch-offset,false)
 })
 window.drawDock=()=>{
   if(bar.hidden||!state.apps)return
   reset()
   const {choices,active,index,fraction}=paneGroups.view(state.apps,state.groups,activeId,anchors)
   if(active.id!==activeId){activeId=active.id;localStorage.setItem('dockGroup',String(activeId))}
   filter.firstChild.textContent=active.name
   filter.setAttribute('aria-label',active.name+' · '+active.rows.length+' 个应用 · Shift + 滚轮切组')
   $('groupChoices').replaceChildren(...choices.map(g=>{
     const b=element('button')
     b.setAttribute('aria-pressed',String(g.id===activeId))
     b.append(element('span',g.name),element('small',String(g.rows.length)))
     b.onclick=()=>choose(g.id)
     return b
   }))
   if(!picker.hidden)lookup()
   const rows=visibleRows=active.rows
   strip.replaceChildren()
   const details=paneSearch.details(state.apps)
   for(const a of rows){
     const b=element('button')
     b.setAttribute('aria-label',details.has(a.id)?a.name+' · '+details.get(a.id):a.name)
     b.classList.toggle('pinned',!!a.favorite)
     b.append(appIcon(a))
     b.onclick=e=>run(()=>api.access(a.id,e?.shiftKey?'newApp':'launchApp'))
     b.setAttribute('aria-description',!a.exe?'右键打开侧栏管理，Shift + 右键更换图标':'Shift + 单击新开，右键定位程序，Shift + 右键更换图标')
     b.oncontextmenu=e=>{
       e.preventDefault()
       if(busy||popup()||drag?.moved)return
       if(e.shiftKey)changeAppIcon(a)
       else if(!a.exe)manage()
       else run(()=>api.access(a.id,'showApp'))
     }
     strip.append(b)
   }
   const label=activeId>0?'添加应用到「'+active.name+'」':'添加应用到全部'
   $('dockAdd').hidden=!rows.length
   $('dockAdd').title=label
   $('dockAdd').setAttribute('aria-label',label)
   if(!rows.length){
     const add=element('button')
     add.setAttribute('aria-label',label)
     add.append(element('span','＋','appIcon'));add.onclick=addApps;strip.append(add)
   }
   measure(index+(prefs.snap?0:fraction))
 }
 window.addEventListener('resize',()=>{pointer=null;reset();measure()})

})()
