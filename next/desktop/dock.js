'use strict'
;(()=>{
 const bar=$('dock'),deck=$('deck'),strip=$('launchers'),tip=$('caption')
 const rail=$('rail'),motion=dockMotion()
 const picker=$('dockGroups'),filter=$('dockFilter')
 let activeId=Number(localStorage.getItem('dockGroup'))||0,anchors={},visibleRows=[]
 try{const saved=JSON.parse(localStorage.getItem('dockAnchors'));if(saved&&typeof saved==='object'&&!Array.isArray(saved))anchors=saved}catch{}
 const importTarget=()=>activeId>0&&(picker.hidden||!$('dockQuery').value.trim())?activeId:0
 dropZone(bar,null,importTarget)
 let noticeTimer
 function hideNotice(){
   clearTimeout(noticeTimer)
   const out=$('dockNotice')
   window.panePopup.clear(out)
   out.hidden=true
 }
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
       hideNotice()
       $('files').click()
       switchView(false,{files:true})
     }
     out.append(open)
   }
   const animate=out.hidden
   out.hidden=false
   window.panePopup.place(out,$('dockAdd').hidden?rail:$('dockAdd'),{edge:deck,side:'above',animate})
   api.holdNotice?.(shelf)
   noticeTimer=setTimeout(hideNotice,shelf?4400:2400)
 }
 function addApps(){
   if(busy||drag?.moved)return
   const group=importTarget()
   if(popup())showGroups(false)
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
 const popup=()=>!picker.hidden
 window.refreshDockRegion=()=>updateRegion()
 window.closeDockPopup=()=>{if(popup())showGroups(false);hideNotice();reset()}
 function remember(){
   const index=Math.round(offset/pitch),id=visibleRows[index]?.id
   const fraction=prefs.snap?0:offset/pitch-index
   const last=anchors[activeId]
   if(id!=null&&((last?.id??last)!==id||(last?.fraction||0)!==fraction)){
     anchors[activeId]=fraction?{id,fraction}:id
     localStorage.setItem('dockAnchors',JSON.stringify(anchors))
   }
 }
 let spring
 function stopSpring(){
   spring?.cancel()
   spring=null
 }
 function stretch(before){
   if(!before||reduced.matches||bar.hidden||!deck.animate)return
   const width=deck.offsetWidth
   if(!width)return
   // Animate the glass only. The centered rail and the native hit region stay at final size.
   const delta=Math.min(22,width*.04,Math.max(8,Math.abs(before-width)/2))
   const press=1-2*delta/width
   const shrink=before>=width
   const frames=[
     {transform:'scaleX('+(shrink?1:press)+')'},
     {transform:'scaleX('+(shrink?press:1)+')',offset:.32},
     {transform:'scaleX('+(shrink?1:1-(1-press)*.26)+')',offset:.61},
     {transform:'scaleX('+(shrink?1-(1-press)*.14:1)+')',offset:.81},
     {transform:'scaleX(1)'}
   ]
   try{
     const current=deck.animate(frames.map(frame=>({...frame,easing:'ease-in-out'})),
       {pseudoElement:'::after',duration:320})
     spring=current
     current.onfinish=()=>{if(spring===current)spring=null}
   }catch{/* Older renderers keep the final static glass. */}
 }
 function choose(id){
   if(busy||drag)return
   if(activeId===id){if(popup())showGroups(false);return}
   const before=deck.offsetWidth
   stopSpring()
   remember()
   activeId=id
   localStorage.setItem('dockGroup',String(id))
   if(popup())showGroups(false)
   window.drawDock()
   stretch(before)
 }
 function manage(){
   if(busy)return
   showGroups(false)
   section(true);applyGroup(activeId)
   switchView(false,{group:activeId})
 }
 $('manageGroups').onclick=manage
 filter.onclick=()=>showGroups(picker.hidden)
 bar.addEventListener('pointerdown',e=>{
   if(popup()&&!picker.contains(e.target)&&!filter.contains(e.target)&&!strip.contains(e.target))showGroups(false)
 })
 strip.addEventListener('click',e=>{
   if(!picker.hidden){e.stopImmediatePropagation();showGroups(false)}
 },true)
 window.addEventListener('blur',()=>{if(popup())showGroups(false)})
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
   const results=paneSearch.quick(state,q,history,window.webEntries?.())
   const details=results.some(h=>h.app)&&paneSearch.details(state.apps||[])
   for(const hit of results){
     const b=element('button')
     if(hit.type==='app'){
       const a=hit.app
       b.append(element('span',a.name),element('small',details.get(a.id)||a.exe||a.source),element('em','应用 · 切换或启动'))
       b.title=[a.exe,a.source].filter(Boolean).join('\n')
       b.onclick=e=>{
         if(busy)return
         showGroups(false)
         run(()=>api.access(a.id,e?.shiftKey?'newApp':'launchApp'))
       }
     }else if(hit.type==='web'){
       b.append(element('span',hit.name),element('small',hit.path),element('em','网页 · 核对后打开'))
       b.title=hit.path
       b.onclick=async()=>{
         if(busy)return
         showGroups(false)
         try{
           const result=await api.web('open',hit.id)
           if(result.error)notifyImport(result.error)
         }catch{notifyImport('无法打开网页')}
       }
     }else{
       const label=hit.type==='file'?'暂存文件':'固定目录'
       const action=label+(hit.status?' · '+hit.status:'')+' · 架内查看'
       b.append(element('span',hit.name),element('small',hit.path),element('em',action))
       b.title=action+' · Ctrl+回车打开\n'+hit.path
       b.openDirect=()=>{
         if(busy||document.querySelector('dialog[open]'))return
         showGroups(false)
         run(async()=>{
           try{return await (hit.type==='dir'?api.open(hit.path):api.access(hit.id,'openItem'))}
           catch(e){notifyImport(e.message.split('Error: ').pop());throw e}
         })
       }
       b.onclick=()=>{
         if(busy||document.querySelector('dialog[open]'))return
         showGroups(false)
         queueShelfHit(hit)
         switchView(false,{hit})
       }
     }
     hits.append(b)
   }
   if(!hits.children.length)hits.textContent='没有匹配的应用、暂存文件或固定目录'
   else highlightHit(0)
 }
 window.refreshWebHits=()=>{if(!picker.hidden)lookup()}
 query.oninput=lookup
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 reduced.addEventListener?.('change',stopSpring)
 let tipTimer,hoverFrame=0,hoverButton=null,zoomed=new Set()
 let pitch=62,frame=0,offset=0,pointer=null
 const defaults={skin:'crystal',dark:'crystal',size:46,alpha:22,blur:52,auto:false,snap:true,speed:100,inertia:50}
 // The old keys stay in v1 exports. Use only the material shared by Pane and Dock.
 function normalized(value){
   const p={...defaults}
   if(!value||typeof value!=='object'||Array.isArray(value))return p
   for(const [key,min,max,step] of [['size',32,60,2],['speed',50,200,10],['inertia',0,100,5],['alpha',0,100,1],['blur',0,100,1]]){
     const n=value[key]
     if(Number.isInteger(n)&&n>=min&&n<=max&&(n-min)%step===0)p[key]=n
   }
   for(const key of ['snap','auto'])if(typeof value[key]==='boolean')p[key]=value[key]
   return p
 }
 let prefs={...defaults}
 try{prefs=normalized(JSON.parse(localStorage.getItem('dockStyle')))}catch{}
 // Loading or previewing an old profile never writes it. Back it up on the first actual save.
 function persistStyle(){
   const raw=localStorage.getItem('dockStyle')
   if(raw!=null){
     let old
     try{old=JSON.parse(raw)}catch{}
     const key=typeof old?.blur!=='number'?'dockStyle.beforeBlur':
       old.skin!=='crystal'||old.dark!=='crystal'?'dockStyle.beforeJelly':null
     if(key&&localStorage.getItem(key)==null)localStorage.setItem(key,raw)
   }
   localStorage.setItem('dockStyle',JSON.stringify(prefs))
 }
 let regionFrame=0
 function updateRegion(){
   if(regionFrame||bar.hidden)return
   regionFrame=requestAnimationFrame(()=>{
     regionFrame=0
     if(bar.hidden||bar.classList.contains('asleep'))return
     const extras=[]
     for(const el of [tip,picker,$('dockNotice'),$('inbox')]){
       if(el===$('inbox')&&!el.open)continue
       if(el.hidden||!el.getBoundingClientRect)continue
       const r=el===tip?el.getBoundingClientRect():
         {left:el.offsetLeft,top:el.offsetTop,width:el.offsetWidth,height:el.offsetHeight}
       const pad=el===tip?5:10
       if(r.width&&r.height)extras.push({x:Math.floor(r.left)-pad,y:Math.floor(r.top)-pad,width:Math.ceil(r.width)+pad*2,height:Math.ceil(r.height)+pad*2})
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
 function style(){
   motion.tune(prefs.inertia)
   pitch=prefs.size+16
   bar.dataset.skin=prefs.skin
   window.panelGlass?.()
   bar.style.setProperty('--size',prefs.size+'px')
   bar.style.setProperty('--glass-fill',prefs.alpha+'%')
   bar.style.setProperty('--frost',prefs.blur*.3+'%')
   bar.style.setProperty('--glass-softness',prefs.blur*.32+'px')
   updateRegion()
 }
 window.dockPreferences=()=>({...prefs})
 function applyPreferences(value,save){
   prefs=normalized(value)
   if(save)persistStyle()
   style()
   if(!bar.hidden){
     reset();measure();remember()
     if(!$('inbox').open)api.appearance(popup(),prefs.auto)
   }
 }
 window.applyDockPreferences=value=>applyPreferences(value,true)
 function showGroups(open){
   picker.hidden=!open
   filter.setAttribute('aria-expanded',String(open))
   pointer=null
   query.value='';lookup()
   reset()
   if(open){
     hideNotice()
     window.panePopup.place(picker,filter,{side:'above',edge:deck})
     query.focus({preventScroll:true})
   }else window.panePopup.clear(picker)
   api.appearance(open,prefs.auto)
   updateRegion()
 }
 $('customize').onclick=()=>{
   if(popup())showGroups(false)
   api.openControl()
 }
 api.dockReflow?.(()=>{pointer=null;reset();measure()})
 api.sleep(value=>{
   stopSpring()
   bar.classList.toggle('asleep',value)
   if(!value)updateRegion()

   reset()
 })
 window.dockLayout=visible=>{
   hideNotice()
   window.panePopup.clear(picker)
   bar.classList.remove('asleep');picker.hidden=true;filter.setAttribute("aria-expanded","false")
   if(visible){api.appearance(false,prefs.auto);window.drawDock()}
 }
 style()
 let barVisible=false
 api.barVisible?.(visible=>{
   barVisible=visible
   $('showDock').setAttribute('aria-pressed',String(visible))
   $('showDock').textContent=visible?'隐藏 Dock':'显示 Dock'
   localStorage.setItem('dock',visible?'on':'off')
 })
 function switchView(show,route){
   if(busy||document.querySelector('dialog[open]:not(.inlineInbox)'))return
   api.dock(show,route)
 }
 $('showDock').onclick=()=>switchView(!barVisible)
 window.addEventListener('storage',e=>{
   if(e.key!=='dockStyle'||!e.newValue)return
   try{applyPreferences(JSON.parse(e.newValue),false)}catch{}
 })
 $('panelKey').onclick=()=>switchView(false)
 function clock(){
   const d=new Date(),pad=n=>String(n).padStart(2,'0')
   $('clock').textContent=pad(d.getHours())+':'+pad(d.getMinutes())
   $('clock').append(element('small',(d.getMonth()+1)+'月'+d.getDate()+'日 · 周'+'日一二三四五六'[d.getDay()]))
 }
 clock();setInterval(clock,15000)
 function reset(){
   clearTimeout(tipTimer)
   tip.hidden=true
   if(hoverFrame)cancelAnimationFrame(hoverFrame)
   hoverFrame=0;hoverButton=null
   for(const icon of zoomed)icon.style.transform=''
   if(zoomed.size)updateRegion()
   zoomed.clear()
 }
 function showTip(b){
   if(popup()||$('inbox').open||frame||!$('dockNotice').hidden)return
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
 let drag=null,blockClick=false,nextSwitch=0,sortIndex=null
 strip.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary||busy||popup())return
   blockClick=false
   if(e.altKey){
     blockClick=true
     e.preventDefault()
     if(activeId!==0){notifyImport('切到全部应用后再按 Alt 拖动排序');return}
     const source=e.target.closest('button')
     const row=visibleRows[Array.from(strip.children).indexOf(source)]
     if(!row||visibleRows.length<2)return
     cancelAnimationFrame(frame);frame=0;reset()
     motion.drag(offset)
     drag={id:e.pointerId,source,row,moved:true}
     source.classList.add('sorting')
     rail.classList.add('dragging')
     strip.setPointerCapture(e.pointerId)
     return
   }
   if(strip.children.length===1)return
   drag={id:e.pointerId,start:e.clientX,x:e.clientX,time:performance.now(),velocity:0,moved:false}
 }
 function clearMark(gesture){
   gesture.mark?.classList.remove('insertLeft','insertRight')
   gesture.mark=null
 }
 function sortTarget(e,gesture){
   clearMark(gesture)
   const box=rail.getBoundingClientRect()
   if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)return
   for(const [i,b] of Array.from(strip.children).entries()){
     const rect=b.getBoundingClientRect()
     if(e.clientX<rect.left||e.clientX>=rect.right)continue
     const row=visibleRows[i]
     if(!row||row.id===gesture.row.id)return
     if(row.favorite!==gesture.row.favorite)return {invalid:true}
     const after=e.clientX>=(rect.left+rect.right)/2
     b.classList.add(after?'insertRight':'insertLeft')
     gesture.mark=b
     return {id:row.id,after}
   }
 }
 function dragMove(e){
   if(!drag||drag.id!==e.pointerId)return false
   if(drag.source){sortTarget(e,drag);return true}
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
   if(gesture.source){
     gesture.source.classList.remove('sorting')
     const target=e.type==='pointerup'&&gesture.source.isConnected&&!busy&&!popup()&&sortTarget(e,gesture)
     clearMark(gesture)
     if(target?.invalid)notifyImport('星标和普通应用分区排序')
     else if(target){
       sortIndex=prefs.snap?Math.round(offset/pitch):offset/pitch
       run(()=>api.move(gesture.row.id,target.id,target.after))
     }
     return
   }
   const velocity=e.type==='pointerup'&&!reduced.matches&&performance.now()-gesture.time<75?gesture.velocity:0
   slide(Math.max(-pitch*5,Math.min(pitch*5,velocity*prefs.inertia*2)),false,prefs.snap)
 }
 function abortSort(){
   if(drag?.source)finish({pointerId:drag.id,type:'pointercancel'})
 }
 window.addEventListener('blur',abortSort)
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
 // A quick click must not flash a tooltip just before its menu opens.
 deck.onpointerover=e=>{
   const b=e.target.closest('button,[role="button"]')
   if(b?.contains(e.relatedTarget))return
   reset()
   if(b&&!strip.contains(b)&&!b.title&&!b.disabled)
     tipTimer=setTimeout(()=>{if(b.matches(':hover'))showTip(b)},360)
 }
 deck.addEventListener('pointerdown',e=>{
   if(!strip.contains(e.target))reset()
 })
 deck.onpointerleave=reset
 strip.onpointermove=e=>{
   pointer={x:e.clientX,y:e.clientY}
   if(dragMove(e)||frame||popup()||$('inbox').open)return
   hoverButton=e.target.closest('button')
   if(!hoverFrame)hoverFrame=requestAnimationFrame(()=>{
     hoverFrame=0
     if(!pointer||frame||popup()||$('inbox').open||bar.hidden||drag?.moved)return
     magnify(pointer.x)
     const b=hoverButton
     if(b&&(tip.hidden||tip.textContent!==b.getAttribute("aria-label")))showTip(b)
   })
 }
 strip.onpointerleave=()=>{if(drag&&!drag.moved)drag=null;pointer=null;reset()}
 deck.onfocusin=e=>{if(strip.contains(e.target)&&e.target.matches(':focus-visible'))showTip(e.target)}
 deck.onfocusout=reset
 document.addEventListener('keydown',e=>{
   if($('inbox').open||bar.hidden||e.isComposing||e.keyCode===229)return
   if(drag?.source&&e.key==='Escape'){e.preventDefault();abortSort();return}
   if(e.key==='F5'){
     e.preventDefault()
     if(!e.repeat&&!busy&&!drag&&!popup())$('reload').click()
     return
   }
   if(e.ctrlKey&&e.key.toLowerCase()==='f'){
     e.preventDefault()
     if(picker.hidden)showGroups(true)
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
     if(e.key==='Escape'){showGroups(false);filter.focus()}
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
   abortSort()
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
     b.onclick=e=>run(()=>api.access(a.id,a.exe&&e?.ctrlKey?'manageWindow':e?.shiftKey?'newApp':'launchApp'))
     b.setAttribute('aria-description',!a.exe?'右键启动或结束，Shift + 右键更换图标':'Alt + 拖动排序，Ctrl + 单击管理窗口，Shift + 单击新开，右键启动或结束，Shift + 右键更换图标')
     b.oncontextmenu=e=>{
       e.preventDefault()
       if(busy||popup()||drag?.moved)return
       if(e.shiftKey)changeAppIcon(a)
       else run(()=>api.access(a.id,'appMenu'))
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
   if(sortIndex!==null&&activeId===0){measure(sortIndex);remember()}
   else measure(index+(prefs.snap?0:fraction))
   sortIndex=null
 }
 window.addEventListener('resize',()=>{stopSpring();pointer=null;reset();measure()})

})()
