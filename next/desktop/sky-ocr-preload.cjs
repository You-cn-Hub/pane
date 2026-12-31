const {ipcRenderer}=require('electron')
window.addEventListener('DOMContentLoaded',()=>{
 const $=s=>document.querySelector(s),surface=$('#surface'),box=$('#selection'),hint=$('#hint')
 let start,ready=false
 function send(op,value){ipcRenderer.send('ocr-action',op,value)}
 window.addEventListener('keydown',e=>{if(e.isTrusted&&e.key==='Escape')send('close')})
 surface.oncontextmenu=e=>{e.preventDefault();if(e.isTrusted)send('close')}
 surface.onpointerdown=e=>{
   if(!ready||!e.isTrusted||!e.isPrimary||e.button!==0)return
   start=[e.clientX,e.clientY,e.pointerId]
   surface.setPointerCapture(e.pointerId)
   hint.hidden=true
 }
 function shape(e){
   const x=Math.min(innerWidth,Math.max(0,e.clientX)),y=Math.min(innerHeight,Math.max(0,e.clientY))
   return [Math.min(start[0],x),Math.min(start[1],y),Math.abs(x-start[0]),Math.abs(y-start[1])].map(Math.round)
 }
 surface.onpointermove=e=>{
   if(!start||e.pointerId!==start[2])return
   const [x,y,w,h]=shape(e)
   Object.assign(box.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
   box.hidden=false
 }
 surface.onpointerup=e=>{
   if(!start||!e.isTrusted||e.pointerId!==start[2])return
   ready=false
   send('select',shape(e))
   start=null
 }
 surface.onpointercancel=()=>send('close')
 $('#close').onclick=e=>{if(e.isTrusted)send('close')}
 $('#copy').onclick=e=>{if(e.isTrusted)send('copy')}
 ipcRenderer.on('ocr-state',(_,kind,value)=>{
   if(kind==='select'||kind==='retry'){
     ready=true;hint.hidden=false;box.hidden=true
     hint.textContent=value||'拖动框选文字 · 仅本机识别 · Esc 或右键取消'
   }else if(kind==='copied')$('#copy').textContent='已复制'
   else{
     surface.hidden=true;$('article').hidden=false
     $('pre').textContent=value
     $('#copy').disabled=kind!=='text'
   }
 })
})
