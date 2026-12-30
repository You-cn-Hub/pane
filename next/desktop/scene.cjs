'use strict'
const path=require('node:path')
module.exports=async function scene({groupId,ids,target,expected},{apps,pins,activate,open,verify}){
 const group=apps.groups().find(g=>g.id===groupId)
 if(!group||!Array.isArray(ids)||ids.length>8||(!target&&!ids.length)||new Set(ids).size!==ids.length||
   ids.some(id=>!Number.isSafeInteger(id)||!group.ids.includes(id))||typeof target!=='string'||(target&&!pins.includes(target)))throw Error('请重新选择场景')
 const records=ids.map(id=>apps.get(id))
 if(records.some(r=>!r||r.review||r.args||!['exe','lnk'].includes(r.kind)||!r.exe))throw Error('场景中有未核对或带参数的入口，请单独打开')
 if(!Array.isArray(expected)||expected.length!==records.length||records.some((r,i)=>expected[i]!==r.exe))
   throw Error('场景中的程序路径已变化，请重新选择')
 if(target)await verify(target)
 const unique=new Map()
 for(const r of records){
   const key=path.win32.normalize(r.exe).toLowerCase()
   if(!unique.has(key))unique.set(key,r)
 }
 let count=0
 const failed=[]
 for(const r of unique.values()){
   try{if(await activate(r)===false)failed.push(r.name);else count++}
   catch{failed.push(r.name)}
 }
 if(target){
   try{await verify(target);await open(target);count++}catch{failed.push('项目目录')}
 }
 return '已处理 '+count+' 项'+(ids.length>unique.size?' · 同程序已合并':'')+(failed.length?' · 未完成：'+failed.join('、'):'')
}
