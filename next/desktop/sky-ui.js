'use strict'
window.skyDock=(query,lookup,reflow)=>{
 const mode=$('skyMode'),panel=$('skyPanel'),run=$('skyRun'),voice=$('skyVoice'),cancel=$('skyCancel')
 const placeholder=query.placeholder
 let serial=0,timer,pending=false,sequence=false
 const render=(title,detail)=>{
   $('skyTitle').textContent=title
   $('skyDetail').textContent=detail
   reflow()
 }
 function wait(value){
   pending=value;query.disabled=value;voice.disabled=value;$('skyOCR').disabled=value
   cancel.hidden=!value;run.hidden=value;run.disabled=true
 }
 function reset(){
   if(panel.hidden)return
   ++serial;clearTimeout(timer)
   api.skyStop().catch(()=>{})
   wait(false);sequence=false;panel.hidden=true
   mode.setAttribute('aria-pressed','false')
   query.placeholder=placeholder;query.value=''
 }
 function preview(){
   $('dockHits').hidden=$('groupChoices').hidden=true
   const input=query.value,id=++serial
   run.disabled=true;sequence=false
   clearTimeout(timer)
   if(!input.trim())return render('本机指令','输入「打开」加软件名。多步操作用「然后」分隔，确认后执行。框选取字仅在本机处理。')
   render('正在匹配…','仅使用本机能力')
   timer=setTimeout(async()=>{
     const p=await api.skyPreview(input).catch(()=>({error:'预览失败'}))
     if(id!==serial||input!==query.value||panel.hidden||pending)return
     sequence=p.kind==='sequence'
     run.disabled=!p.title
     render(p.title||'无法执行',p.detail||p.error)
   },130)
 }
 mode.onclick=()=>{
   if(panel.hidden){
     panel.hidden=false;mode.setAttribute('aria-pressed','true')
     query.placeholder='输入本机指令 · 回车选中确认按钮';query.value=''
   }else reset()
   lookup();query.focus()
 }
 for(const b of $('skyExamples').children)b.onclick=()=>{
   if(pending)return
   query.value=b.dataset.example||b.textContent;preview();query.focus()
 }
 cancel.onclick=()=>{if(pending)api.skyStop().catch(()=>{})}
 panel.addEventListener('sky-start',e=>{
   ++serial;clearTimeout(timer);wait(true)
   if(e.detail!=='execute')sequence=false
   const speak=e.detail==='voice'
   if(e.detail==='ocr')return render('框选取字','拖动选择文字，Esc 取消。')
   render(speak?'正在听…':'正在执行…',speak?'本机识别一句话，随时可停止。':$('skyDetail').textContent)
 })
 panel.addEventListener('sky-progress',e=>{
   if(!pending||panel.hidden)return
   const {step,total,title}=JSON.parse(e.detail)
   render('执行中 · '+step+' / '+total,title+'。停止会取消后续步骤。')
 })
 panel.addEventListener('sky-done',e=>{
   if(!pending||panel.hidden)return
   const result=JSON.parse(e.detail)
   wait(false)
   if(result.text){query.value=result.text;preview()}
   else render(result.done||'未完成',result.error||'仅在本机处理')
   query.focus()
 })
 return {get active(){return !panel.hidden},get executing(){return pending&&sequence},reset,preview}
}
