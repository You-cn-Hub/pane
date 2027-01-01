'use strict'
const dispatchLog=(()=>{
 const key='paneDispatch.v1'
 const labels=['收到文本','确认取消','失败','等待输入','未确认','未派发']
 function state(row){
   if(!row)return '未派发'
   if(row.reply)return '收到文本'
   if(['代理已确认取消','任务已取消'].includes(row.status))return '确认取消'
   if(['任务失败','请求被拒绝'].includes(row.status))return '失败'
   if(['需要更多输入','需要认证'].includes(row.status))return '等待输入'
   return '未确认'
 }
 function valid(item){
   return typeof item?.route==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(item.route)&&
     Number.isSafeInteger(item.time)&&item.time>0&&item.time<=8640000000000000&&['A','B'].includes(item.first)&&
     labels.includes(item.A)&&labels.includes(item.B)&&Object.keys(item).length===5
 }
 function read(storage){
   const data=JSON.parse(storage.getItem(key)??'[]')
   if(!Array.isArray(data)||data.length>30||!data.every(valid))throw Error('记录异常')
   return data
 }
 function save(storage,result,first,time){
   const status=k=>state(result.results.find(r=>r.to===k))
   const item={route:result.route,time,first,A:status('A'),B:status('B')}
   if(!valid(item))throw Error('记录无效')
   const rows=read(storage).filter(r=>r.route!==item.route)
   storage.setItem(key,JSON.stringify([item,...rows].slice(0,30)))
 }
 function review(row,now){
   if(![row.A,row.B].some(v=>v==='未确认'||v==='等待输入'))return ''
   if(row.time>now)return '待核对 · 本机时间异常'
   return now-row.time>=86400000?'待核对 · 开始已满 24 小时':'待核对'
 }
 return {key,read,save,review}
})()
if(typeof module!=='undefined')module.exports=dispatchLog
