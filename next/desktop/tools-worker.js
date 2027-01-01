'use strict'
function processTool(id,text){
 if(typeof text!=='string'||!text||text.length>65536||new TextEncoder().encode(text).length>65536)throw Error()
 if(id==='json'){
   // Validate once, then edit only whitespace outside strings.
   try{JSON.parse(text)}catch{return {status:'JSON 语法无效，请检查引号、逗号和括号'}}
   let output='',depth=0,quoted=false,escaped=false,last=''
   const indent=()=>'\n'+'  '.repeat(depth)
   for(const c of text){
     if(quoted){
       output+=c
       if(escaped)escaped=false
       else if(c==='\\')escaped=true
       else if(c==='"')quoted=false
       continue
     }
     if(/\s/.test(c))continue
     const closing=c==='}'||c===']',opened=last==='{'||last==='['
     if(closing)depth--
     if((closing&&!opened)||(!closing&&opened)||last===',')output+=indent()
     if(c==='{'||c==='['){if(++depth>64)return {status:'JSON 嵌套超过 64 层'}}
     quoted=c==='"'
     output+=c===':'?': ':c
     last=c
     if(output.length>262144)return {status:'排版结果过长，请分段处理'}
   }
   return {output,status:'JSON 语法有效 · 保留原始数值和键顺序，不检查重复键'}
 }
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
