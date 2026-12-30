'use strict'
// A flyout grows from the projected centre of the button, even when clamped to an edge.
// Use layout dimensions throughout. An animated DOMRect would also shrink the native hit region.
;(()=>{
 const live=new Map()
 const reduce=matchMedia('(prefers-reduced-motion: reduce)')
 function clear(box){
   const item=live.get(box)
   if(!item)return
   live.delete(box)
   item.observer.disconnect()
   item.animation?.cancel()
   delete box.dataset.placed
   for(const key of ['left','top','maxHeight','transformOrigin'])box.style[key]=''
 }
 function place(box,trigger,{side='below',edge=trigger,animate=true}={}){
   if(!box||!trigger||!box.offsetWidth||!trigger.offsetWidth)return
   let item=live.get(box)
   if(item&&(item.trigger!==trigger||item.edge!==edge)){clear(box);item=null}
   if(!item){
     const reflow=()=>{
       if(!live.has(box))return
       place(box,trigger,{side,edge,animate:false})
       if(edge!==trigger)window.refreshDockRegion?.()
     }
     const observer=new ResizeObserver(reflow)
     item={trigger,edge,observer,reflow}
     live.set(box,item)
     for(const el of new Set([box,trigger,edge]))observer.observe(el)
   }
   const anchor=trigger.getBoundingClientRect(),boundary=edge.getBoundingClientRect()
   const cx=anchor.left+anchor.width/2,cy=boundary.top+boundary.height/2
   const pad=10,gap=edge===trigger?6:12
   const end=Math.floor(cy-edge.offsetHeight/2-gap),start=Math.ceil(cy+edge.offsetHeight/2+gap)
   const up=end-pad,down=innerHeight-pad-start
   const needed=Math.min(box.scrollHeight+2,innerHeight-2*pad)
   const above=side==='above'?up>=needed||up>=down:down<needed&&up>down
   box.style.maxHeight=Math.max(0,above?up:down)+'px'
   const width=box.offsetWidth,height=box.offsetHeight
   const left=Math.round(Math.min(Math.max(pad,cx-width/2),Math.max(0,innerWidth-pad-width)))
   const top=above?end-height:start
   box.style.left=left+'px'
   box.style.top=top+'px'
   box.style.transformOrigin=(cx-left)+'px '+(above?'100%':'0%')
   const target=above?'above':'below'
   if(box.dataset.placed!==target)box.dataset.placed=target
   if(animate){
     item.animation?.cancel()
     if(!reduce.matches)item.animation=box.animate([
       {opacity:.52,transform:'scale(.82,.65)'},
       {opacity:1,transform:'scale(1.006,1.01)',offset:.76},
       {opacity:1,transform:'scale(1)'}
     ],{duration:210,easing:'cubic-bezier(.2,.72,.32,1)'})
   }
   return {left,top,width,height,right:left+width,bottom:top+height}
 }
 window.panePopup={place,clear}
 window.addEventListener('resize',()=>{for(const item of live.values())item.reflow()})
 // Native popovers still own light dismissal, Escape, focus return and accessibility.
 document.addEventListener('beforetoggle',event=>{
   const box=event.target
   if(!box.matches('.flyout[popover]'))return
   if(event.newState==='closed'){clear(box);return}
   const trigger=event.source||document.querySelector('[popovertarget="'+CSS.escape(box.id)+'"]')
   requestAnimationFrame(()=>{
     if(box.matches(':popover-open')&&!live.has(box))place(box,trigger)
   })
 },true)
})()
