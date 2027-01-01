'use strict'
function processTool(id,text){
 if(typeof text!=='string'||!text||text.length>65536||new TextEncoder().encode(text).length>65536)throw Error()
 if(id==='cost'){
   const [head,...rows]=text.trim().split(/\r\n?|\n/)
   const match=/^([a-zA-Z]{3})\s+([1-9]\d{0,6})$/.exec(head.trim())
   if(!match)return {status:'首行请填三字母币种和调用次数（1 至 9999999）'}
   const currency=match[1].toUpperCase(),count=BigInt(match[2])
   const charges=new Map()
   // Price has six decimals per million tokens. Amounts use 10^-12 currency units.
   for(const line of rows){
     const row=/^(输入|缓存|输出)\s+(0|[1-9]\d{0,11})\s+(0|[1-9]\d{0,8})(?:\.(\d{1,6}))?$/.exec(line.trim())
     if(!row)return {status:'每行填类别、非负整数 token 数（最多 12 位）、每百万单价（最多 9 位整数和 6 位小数）'}
     if(charges.has(row[1]))return {status:'同一类别只能填一行，避免重复计费'}
     charges.set(row[1],BigInt(row[2])*BigInt(row[3]+(row[4]||'').padEnd(6,'0')))
   }
   if(!charges.has('输入')||!charges.has('输出'))return {status:'请同时填写输入和输出，无用量请填 0'}
   function money(n){
     const value=n.toString().padStart(13,'0')
     const fraction=value.slice(-12).replace(/0+$/,'')
     return currency+' '+value.slice(0,-12)+(fraction?'.'+fraction:'')
   }
   const total=[...charges.values()].reduce((a,b)=>a+b,0n)
   const parts=[...charges].map(([key,value])=>key+' · '+money(value))
   return {status:'按本次手填用量和单价试算 · 未写入账单',
     output:[...parts,'每次合计 · '+money(total),count+' 次预计 · '+money(total*count)].join('\n')}
 }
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
