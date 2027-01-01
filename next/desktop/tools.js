'use strict'
;(()=>{
 const el=id=>document.getElementById('tool'+id)
 const choice=el('Choice'),input=el('Text'),allow=el('Allow'),run=el('Run'),out=el('Result'),status=el('Status')
 const catalog=new Map([
   ['cost','API 成本试算 · 首行填币种和调用次数。下方每行填类别、每次 token 数、每百万 token 单价，用空格分隔。输入不含缓存，缓存行可省略。示例为假设值，不含税费与其他费用。'],
   ['json','JSON 校验与排版 · 只调整字符串外空白，保留重复键和长整数。最多 64 层，不要粘贴密钥。'],
   ['unique','逐行去重 · 保留首次出现顺序，区分大小写和空格，保留末尾换行。']
 ])
 let worker=null,timer,approved=null
 function refresh(){
   run.disabled=!!worker||!catalog.has(choice.value)||!input.value||!allow.checked
 }
 function reset(){
   clearTimeout(timer)
   worker?.terminate()
   worker=approved=null
   allow.checked=input.disabled=false
   // Keep one extra code unit in the field so native truncation cannot pass as 64 KiB.
   const overflow=input.value.length>65536||new TextEncoder().encode(input.value).length>65536
   allow.disabled=overflow||!input.value
   out.value=status.textContent=''
   if(overflow)status.textContent='超过 64 KiB，输入可能已截断。请清空后分段输入。'
   out.hidden=true
   refresh()
 }
 choice.onchange=()=>{
   input.value=''
   reset()
   input.placeholder=choice.value==='cost'?'USD 10\n输入 1000 2\n缓存 500 0.5\n输出 200 5':''
   el('Body').hidden=!catalog.has(choice.value)
   el('About').textContent=catalog.get(choice.value)||''
 }
 window.clearTools=el('Clear').onclick=()=>{choice.value='';choice.onchange()}
 window.addEventListener('pagehide',window.clearTools)
 input.oninput=reset
 allow.onchange=()=>{
   approved=allow.checked?{id:choice.value,text:input.value}:null
   refresh()
 }
 run.onclick=()=>{
   if(run.disabled||worker||allow.disabled||!allow.checked)return
   const job=approved
   reset()
   if(!job||job.id!==choice.value||job.text!==input.value||!catalog.has(job.id))return
   if(new TextEncoder().encode(job.text).length>65536){status.textContent='超过 64 KiB，请缩短输入';return}
   function finish(message,output){
     reset()
     status.textContent=message
     if(typeof output==='string'){out.value=output;out.hidden=false}
   }
   try{
     const current=worker=window.createToolWorker()
     input.disabled=allow.disabled=true
     status.textContent='正在本机处理…'
     timer=setTimeout(()=>{if(worker===current)finish('处理超时，已停止')},2000)
     current.onerror=e=>{e.preventDefault();if(worker===current)finish('工具不可用，已停止')}
     current.onmessage=({data})=>{if(worker===current)finish(data.status,data.output)}
     current.postMessage(job)
   }catch{finish('无法启动工具')}
 }
 window.clearTools()
})()
