'use strict'
;(()=>{
 const bar=$('dock'),deck=$('deck'),strip=$('launchers'),tip=$('caption')
 const rail=$('rail'),studio=$('studio'),motion=dockMotion()
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let pitch=62,passed=false,frame=0,offset=0,pointer=null
 const defaults={skin:'onyx',size:46,alpha:100,auto:false,speed:100,inertia:50}
 let prefs={...defaults}
 try{Object.assign(prefs,JSON.parse(localStorage.getItem('dockStyle')||'{}'))}catch{}
 function style(){
   if(!['onyx','pearl','jade','violet'].includes(prefs.skin))prefs.skin='onyx'
   $('pixels').value=prefs.size;$('alpha').value=prefs.alpha
   prefs.size=Number($('pixels').value);prefs.alpha=Number($('alpha').value)
   $('speed').value=prefs.speed;$('inertia').value=prefs.inertia
   prefs.speed=Number($('speed').value);prefs.inertia=Number($('inertia').value)
   $('rate').textContent=(prefs.speed/100).toFixed(1)+'×'
   $('glide').textContent=prefs.inertia+'%'
   motion.tune(prefs.inertia)
   pitch=prefs.size+16
   $('autoDock').checked=prefs.auto===true
   $('px').textContent=prefs.size+' px';$('pct').textContent=prefs.alpha+'%'
   bar.dataset.skin=prefs.skin
   bar.classList.toggle('pearl',prefs.skin==='pearl')
   bar.style.setProperty('--size',prefs.size+'px')
   bar.style.setProperty('--opacity',prefs.alpha/100)
   for(const b of $('finishes').children)b.setAttribute('aria-pressed',String(b.dataset.skin===prefs.skin))
   localStorage.setItem('dockStyle',JSON.stringify(prefs))
 }
 function settings(open){
   studio.hidden=!open
   reset();passed=false
   api.appearance(open,prefs.auto)
 }
 $('customize').onclick=()=>settings(studio.hidden)
 $('doneStyle').onclick=()=>settings(false)
 $('defaults').onclick=()=>{prefs={...defaults};style();measure()}
 $('finishes').onclick=e=>{if(e.target.dataset.skin){prefs.skin=e.target.dataset.skin;style()}}
 $('pixels').oninput=e=>{prefs.size=Number(e.target.value);style();measure()}
 $('alpha').oninput=e=>{prefs.alpha=Number(e.target.value);style()}
 for(const key of ['speed','inertia'])$(key).oninput=e=>{prefs[key]=Number(e.target.value);style()}
 $('autoDock').onchange=e=>{prefs.auto=e.target.checked;style()}
 api.sleep(value=>{
   bar.classList.toggle('asleep',value)
   passed=value
   reset()
 })
 window.dockLayout=visible=>{
   bar.classList.remove('asleep');studio.hidden=true;passed=false
   if(visible){api.appearance(false,prefs.auto);window.drawDock()}
 }
 style()
 function switchView(show){
   if(busy||document.querySelector('dialog[open]'))return
   localStorage.setItem('dock',show?'on':'off')
   api.dock(show)
 }
 $('showDock').onclick=()=>switchView(true)
 $('panelKey').onclick=()=>switchView(false)
 $('tint').onclick=()=>{
   prefs.skin=prefs.skin==='pearl'?'onyx':'pearl'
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
   for(const b of strip.children)b.firstChild.style.transform=''
 }
 function showTip(b){
   if(!studio.hidden||frame)return
   const r=b.getBoundingClientRect()
   tip.textContent=b.getAttribute('aria-label')
   tip.hidden=false
   const half=tip.offsetWidth/2+6
   tip.style.left=Math.max(half,Math.min(innerWidth-half,r.left+r.width/2))+'px'
 }
 function magnify(x){
   const items=Array.from(strip.children)
   const bounds=rail.getBoundingClientRect()
   const left=strip.getBoundingClientRect().left
   const centers=items.map((_,i)=>left+(i+.5)*pitch)
   items.forEach((b,i)=>{
     const delta=centers[i]-x,dist=Math.abs(delta)
     if(dist>pitch*2.7){if(b.firstChild.style.transform)b.firstChild.style.transform='';return}
     const weight=(1+Math.cos(Math.PI*Math.min(1,dist/(pitch*1.85))))/2
     const push=prefs.size*.42*Math.sin(Math.PI*Math.min(1,dist/(pitch*2.65)))*Math.sign(delta)
     const scale=1+.54*weight
     const half=prefs.size*scale/2
     const shift=delta+x<bounds.left||delta+x>bounds.right?0:Math.max(bounds.left+half-centers[i],Math.min(push,bounds.right-half-centers[i]))
     b.firstChild.style.transform='translate('+shift+'px,'+(-12*weight)+'px) scale('+scale+')'
   })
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
   if(finished&&pointer&&studio.hidden){
     const b=document.elementFromPoint(pointer.x,pointer.y)?.closest('#launchers button')
     if(b){showTip(b);magnify(pointer.x)}
   }
 }
 function measure(){
   if(bar.hidden)return
   cancelAnimationFrame(frame)
   const total=strip.children.length
   const count=Math.min(total,Math.max(1,Math.floor((innerWidth-(innerWidth<620?202:330))/pitch)))
   rail.style.width=count*pitch+'px'
   motion.size(pitch,total-count)
   render(performance.now())
 }
 function slide(amount,snap){
   if(busy||bar.hidden)return
   if(!frame)reset()
   motion.move(amount,performance.now(),snap)
   if(!frame)frame=requestAnimationFrame(render)
 }
 function turn(n){slide(n*pitch,false)}
 $('prevPage').onclick=()=>turn(-1)
 $('nextPage').onclick=()=>turn(1)
 deck.addEventListener('wheel',e=>{
   e.preventDefault()
   const raw=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
   const unit=e.deltaMode===1?pitch/3:e.deltaMode===2?rail.clientWidth:1
   if(!raw||drag)return
   pointer={x:e.clientX,y:e.clientY}
   slide(raw*unit*prefs.speed/100,true)
 },{passive:false})
 let drag=null,blockClick=false
 strip.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary||busy)return
   blockClick=false
   drag={id:e.pointerId,start:e.clientX,from:offset,x:e.clientX,time:performance.now(),velocity:0,moved:false}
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
   const speed=(drag.x-e.clientX)/dt
   drag.velocity=dt>70?0:drag.velocity*.45+speed*.55
   drag.x=e.clientX;drag.time=now
   motion.drag(drag.from+drag.start-drag.x)
   render(now)
   return true
 }
 function finish(e){
   if(!drag||drag.id!==e.pointerId)return
   const gesture=drag;drag=null
   if(!gesture.moved)return
   rail.classList.remove('dragging')
   const velocity=e.type==='pointerup'&&!reduced.matches&&performance.now()-gesture.time<75?gesture.velocity:0
   slide(Math.max(-pitch*5,Math.min(pitch*5,velocity*prefs.inertia*2)),false)
 }
 window.addEventListener('pointerup',finish,true)
 window.addEventListener('pointercancel',finish,true)
 strip.onlostpointercapture=finish
 strip.addEventListener('click',e=>{
   if(blockClick&&e.detail){e.preventDefault();e.stopImmediatePropagation();blockClick=false}
 },true)
 strip.onfocusin=e=>{
   if(drag)return
   const left=e.target.offsetLeft-offset
   if(left<0)slide(left,false)
   else if(left+pitch>rail.clientWidth)slide(left+pitch-rail.clientWidth,false)
 }
 deck.onpointerover=e=>{
   const b=e.target.closest('button')
   if(b&&!strip.contains(b))showTip(b)
   else reset()
 }
 deck.onpointerleave=reset
 strip.onpointermove=e=>{
   pointer={x:e.clientX,y:e.clientY}
   if(dragMove(e)||frame||!studio.hidden)return
   magnify(e.clientX)
   const b=e.target.closest('button')
   if(b&&(tip.hidden||tip.textContent!==b.getAttribute("aria-label")))showTip(b)
 }
 strip.onpointerleave=()=>{if(drag&&!drag.moved)drag=null;pointer=null;reset()}
 deck.onfocusin=e=>{if(e.target.matches(':focus-visible'))showTip(e.target)}
 deck.onfocusout=reset
 document.addEventListener('mousemove',e=>{
   if(drag?.moved||bar.hidden||bar.classList.contains("asleep"))return
   const r=deck.getBoundingClientRect()
   const ignore=e.clientY<r.top-8||e.clientY>r.bottom+3||e.clientX<r.left||e.clientX>r.right
   if(!studio.hidden)return
   if(ignore!==passed){passed=ignore;api.pass(ignore)}
 })
 document.addEventListener('keydown',e=>{
   if(bar.hidden||e.repeat)return
   if(!studio.hidden){if(e.key==='Escape')settings(false);return}
   if(e.key==='Escape')switchView(false)
   if(e.key==='ArrowLeft'||e.key==='ArrowRight')turn(e.key==='ArrowLeft'?-1:1)
 })
 window.drawDock=()=>{
   if(bar.hidden)return
   reset()
   const rows=state.apps||[]
   strip.replaceChildren()
   for(const a of rows){
     const b=element('button')
     b.setAttribute('aria-label',a.name)
     b.classList.toggle('pinned',!!a.favorite)
     b.append(appIcon(a))
     b.onclick=()=>run(()=>api.access(a.id,'launchApp'))
     b.oncontextmenu=e=>{e.preventDefault();run(()=>api.access(a.id,'showApp'))}
     strip.append(b)
   }
   if(!rows.length){
     const add=element('button')
     add.setAttribute('aria-label','打开面板添加应用')
     add.append(element('span','＋','appIcon'));add.onclick=()=>switchView(false);strip.append(add)
   }
   measure()
 }
 window.addEventListener('resize',()=>{pointer=null;reset();measure()})
 if(localStorage.getItem('dock')!=='off')api.dock(true)
})()
