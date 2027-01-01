'use strict'
function processTool(id,text){
 if(typeof text!=='string'||!text||text.length>65536||new TextEncoder().encode(text).length>65536)throw Error()
 if(id==='unique'){
   const lines=text.split(/\r\n?|\n/)
   const final=lines.at(-1)===''
   if(final)lines.pop()
   const rows=[...new Set(lines)]
   return {output:rows.join('\n')+(final?'\n':''),status:'已去除 '+(lines.length-rows.length)+' 行重复内容'}
 }
 throw Error()
}
if(typeof module!=='undefined')module.exports=processTool
else window.createToolWorker=()=>{
 // Only bundled functions enter the worker source. User text travels via postMessage.
 const url=URL.createObjectURL(new Blob([processTool.toString(),'\nself.onmessage=',handleTool.toString()],{type:'text/javascript'}))
 try{return new Worker(url)}finally{URL.revokeObjectURL(url)}
}
function handleTool({data}){
 try{self.postMessage(processTool(data.id,data.text))}
 catch{self.postMessage({status:'输入不符合要求，请检查格式和大小'})}
}
