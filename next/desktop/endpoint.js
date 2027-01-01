'use strict'
const paneEndpoint=(()=>{
function address(raw){
 if(typeof raw!=='string'||raw.length>512||!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}(?:\/[a-zA-Z0-9_.~/-]*)?$/.test(raw))throw Error()
 const url=new URL(raw)
 if(!url.port||url.port<1024||url.href!==(raw===url.origin?raw+'/':raw))throw Error()
 return url
}

function inspect(raw){
 if(!raw.trim())return '未填写'
 try{return address(raw.trim()).href}
 catch{return '请填本机 HTTP 地址，端口 1024–65535，不含参数或密钥'}
}
function report(a,b,ca,cb){
 const x=inspect(a),y=inspect(b)
 const describe=(v,c)=>c?'已发现（身份未核实）':v.startsWith('http:')?'格式有效，待发现':v
 if(x===y&&x.startsWith('http:'))return '两端地址相同，请分别填写两个服务地址'
 return 'A · '+describe(x,ca)+' ｜ B · '+describe(y,cb)+(ca&&cb?' ｜ 请核对身份后再授权':'')
}
class CardError extends Error{}
function textPolicy(card){
 const fail=message=>{throw new CardError(message)}
 const modes=(list,label)=>{
   if(list===undefined)return false
   if(!Array.isArray(list)||list.some(v=>typeof v!=='string'))fail(label+'格式无效')
   if(!list.length)return false
   const ok=list.some(v=>['text','text/plain','text/*','*/*'].includes(v.split(';')[0].trim().toLowerCase()))
   if(!ok)fail(label+'未声明支持纯文本，无法安全派单')
   return true
 }
 const input=modes(card.defaultInputModes,'默认输入'),output=modes(card.defaultOutputModes,'默认输出')
 if(card.skills!==undefined&&!Array.isArray(card.skills))fail('技能列表无效')
 for(const skill of card.skills||[]){
   if(!skill||typeof skill!=='object'||Array.isArray(skill))fail('技能格式无效')
   for(const key of ['securityRequirements','security']){
     if(skill[key]!==undefined&&(!Array.isArray(skill[key])||skill[key].length))
       fail('技能要求认证，当前无法指定单一技能，请在官方客户端核对')
   }
   modes(skill.inputModes,'技能输入')
   modes(skill.outputModes,'技能输出')
 }
 return '纯文本输入'+(input?'已声明':'未知')+' · 输出'+(output?'已声明':'未知')+' · 无显式认证要求'
}
function validate(input,card){
 const fail=message=>{throw new CardError(message)}
 if(typeof card?.name!=='string'||!card.name.trim()||!Array.isArray(card.supportedInterfaces))fail('缺少代理名称或 A2A 接口列表')
 for(const key of ['securityRequirements','security']){
   if(card[key]!==undefined&&(!Array.isArray(card[key])||card[key].length))fail('存在认证要求，请勿在此输入密钥')
 }
 textPolicy(card)
 const flags=card.capabilities
 if(flags?.streaming!==true)fail('未声明支持 SSE 流式回复')
 if(flags.extensions!==undefined&&(!Array.isArray(flags.extensions)||flags.extensions.some(e=>!e||e.required)))fail('不支持此扩展要求')
 const compatible=card.supportedInterfaces.filter(i=>i?.protocolBinding==='JSONRPC'&&i.protocolVersion==='1.0'&&!i.tenant)
 if(!compatible.length)fail('需要无租户的 A2A 1.0 JSON-RPC 接口')
 for(const i of compatible){
   try{
     const target=address(i.url)
     if(target.origin===input.origin&&(input.pathname==='/'||target.pathname===input.pathname))return target
   }catch{}
 }
 fail('接口须与输入的本机地址同源，指定路径时也须一致')
}
function preview(raw,text){
 let input,card
 try{input=address(raw.trim())}catch{return '请先填写有效的本机地址'}
 if(typeof text!=='string'||new TextEncoder().encode(text).length>65536)return '卡片超过 64 KiB'
 try{card=JSON.parse(text)}catch{return '请粘贴完整的 JSON 卡片'}
 try{validate(input,card);return '声明兼容，未连接，未核实身份或流式回复 · '+textPolicy(card)}
 catch(e){return e instanceof CardError?e.message:'卡片格式无效'}
}
function profiles(list){
 if(!Array.isArray(list)||list.length>24)throw Error('最多登记 24 个代理')
 const names=new Set(),urls=new Set()
 return list.map(item=>{
   const label=item?.label,role=item?.role
   if(![label,role].every(v=>typeof v==='string'&&v===v.trim()&&/^[\p{L}\p{N} _.-]{1,24}$/u.test(v)))throw Error('名称和角色请填 1–24 个文字、数字、空格或 . - _')
   const endpoint=address(item.endpoint).href
   if(names.has(label.toLowerCase())||urls.has(endpoint))throw Error('名称或地址重复，请先移除旧登记')
   names.add(label.toLowerCase());urls.add(endpoint)
   return {label,role,endpoint}
 })
}
return {address,report,validate,textPolicy,preview,CardError,profiles}
})()
if(typeof module!=='undefined')module.exports=paneEndpoint
