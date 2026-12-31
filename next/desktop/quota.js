'use strict'
const paneQuota=(()=>{
 const messages={
   offline:'未连接',invalid:'无法验证 codex.exe 的路径、OpenAI 签名或版本',missing:'未安装或文件已移动',
   auth:'未登录或登录已失效，请在 Codex CLI 中处理',timeout:'查询超时',failed:'无法启动或连接 Codex CLI',
   unsupported:'当前 CLI 不支持额度查询',protocol:'无法识别 CLI 返回的数据',busy:'已有查询正在进行',
   unavailable:'无法取得订阅额度，请检查登录和订阅类型',cancelled:'已取消',loading:'正在查询…'
 }
 const periods=[{minutes:300,title:'5 小时',low:10},{minutes:10080,title:'每周',low:25}]
 function view(data,now){
   const updated=data.updatedAt
   const expired=!Number.isFinite(updated)||now<updated||now-updated>=600000
   return periods.map(({minutes,title,low})=>{
     const w=data.windows?.[minutes]
     const empty={title,label:'未知',detail:'',low:false}
     if(data.status!=='ok'||!w)return empty
     if(expired||w.reset<=now)return {...empty,detail:'数据已过期，请刷新'}
     const seconds=Math.ceil((w.reset-now)/1000)
     const days=Math.floor(seconds/86400),hours=Math.floor(seconds/3600)%24
     const pad=n=>String(n).padStart(2,'0')
     const left=(days?days+' 天 ':'')+[hours,Math.floor(seconds/60)%60,seconds%60].map(pad).join(':')
     return {title,label:'剩余 '+w.remaining+'%',low:w.remaining<=low,
       detail:new Date(w.reset).toLocaleString()+' 重置 · 还剩 '+left}
   })
 }
 function attach($,api){
   const box=$('quotaBox'),poll=$('quotaPoll'),start=$('quotaStart'),stop=$('quotaStop')
   let data={status:'offline'},last=null,ticket=0,tick=null,next=0,busy=false
   function render(){
     const now=Date.now()
     const history=last&&data.connected&&['loading','timeout','failed'].includes(data.status)
     const rows=view(history?last:data,now)
     for(const [i,row] of rows.entries()){
       const label=$('quotaValue'+i)
       label.textContent=row.title+' · '+(history&&row.label!=='未知'?'上次 ':'')+row.label+(row.low?' · 额度偏低':'')
       label.classList.toggle('low',row.low)
       $('quotaReset'+i).textContent=row.detail
     }
     const count=rows.filter(r=>r.label!=='未知').length
     $('quotaStatus').textContent=data.status==='ok'?
       (count===2?'已更新':count?'部分窗口未知':'数据已过期')+(data.restricted?' · 常规用量受限':''):
       messages[data.status]||'额度未知'
     if(history&&count)$('quotaStatus').textContent+=' · 历史读数，非实时'
     const updated=history&&count?last.updatedAt:data.updatedAt
     $('quotaTime').textContent=updated?(history?'上次成功查询 ':'更新于 ')+new Date(updated).toLocaleString():''
     start.textContent=data.connected?'刷新':'连接 Codex CLI'
     start.disabled=busy
     stop.hidden=!busy&&!data.connected
     stop.textContent=busy?'取消查询':'断开'
     poll.disabled=!data.connected||busy
   }
   async function request(action){
     if(busy)return
     const id=++ticket
     busy=true
     data={status:'loading',connected:data.connected}
     render()
     let result
     try{result=await api.quota(action)}catch{result={status:'failed'}}
     if(id!==ticket||!box.open)return
     data=result
     if(data.status==='ok')last=data
     else if(!data.connected||!['timeout','failed'].includes(data.status))last=null
     busy=false
     if(data.status!=='ok')poll.checked=false
     next=Date.now()+300000
     render()
   }
   function disconnect(){
     ticket++
     busy=false
     data={status:'offline'}
     last=null
     poll.checked=false
     api.quota('disconnect').catch(()=>{})
     render()
   }
   $('openQuota').onclick=()=>{
     
     box.showModal()
     render()
     tick=setInterval(()=>{
       if(!box.open||document.hidden)return
       if(!busy&&poll.checked&&data.connected&&Date.now()>=next)request('refresh')
       else if(data.status==='ok'||last)render()
     },1000)
   }
   start.onclick=()=>request(data.connected?'refresh':'connect')
   stop.onclick=disconnect
   $('quotaClose').onclick=()=>box.close()
   box.onclose=()=>{clearInterval(tick);disconnect()}
 }
 return {view,attach}
})()
if(typeof module!=='undefined')module.exports=paneQuota
else paneQuota.attach($,api)
