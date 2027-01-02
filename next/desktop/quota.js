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
 // Retain only display fields. Never persist raw billing pages or account identifiers.
 function conflicts(item,records){
   const api=['OpenAI API 费用','OpenAI API 用量'].includes(item.title)
   const same=records.filter(x=>x.title===item.title&&x.scope===item.scope)
   const signature=x=>JSON.stringify(x.rows.map(r=>JSON.stringify([r.period,r.value])).sort())
   const key=signature(item)
   if(same.some(x=>signature(x)===key))return 'duplicate'
   if(!api)return ''
   // Existing ledger periods are fixed-width UTC strings with exclusive ends.
   const ranges=x=>x.rows.map(r=>{
     const m=/^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) 至 (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) UTC（不含结束）$/.exec(r.period)
     if(!m||m[1]>=m[2])throw Error('无法核对本地明细时间，请检查原记录')
     return [m[1],m[2]]
   }).sort(([a],[b])=>a<b?-1:a>b?1:0)
   const incoming=ranges(item)
   for(const old of same){
     const saved=ranges(old)
     let i=0
     for(const [start,end] of incoming){
       while(i<saved.length&&saved[i][1]<=start)i++
       if(i<saved.length&&saved[i][0]<end)return 'overlap'
     }
   }
   return ''
 }
 function importPage(page){
   if(page?.object!=='page'||typeof page.has_more!=='boolean'||!Array.isArray(page.data)||!page.data.length)throw Error('请选择 OpenAI Costs 或 Completions Usage 响应页')
   let kind,previous=0
   const rows=[]
   for(const b of page.data){
     if(b?.object!=='bucket'||!Number.isSafeInteger(b.start_time)||!Number.isSafeInteger(b.end_time)||
        b.start_time<previous||b.end_time<=b.start_time||b.end_time>1e11||!Array.isArray(b.results))throw Error('时间范围重叠或格式错误')
     previous=b.end_time
     const fmt=t=>new Date(t*1000).toISOString().slice(0,19).replace('T',' ')
     for(const r of b.results){
       const type=r?.object
       if(kind&&kind!==type)throw Error('请分开导入费用和用量')
       kind=type
       const period=fmt(b.start_time)+' 至 '+fmt(b.end_time)+' UTC（不含结束）'
       let value
       if(type==='organization.costs.result'){
         if(typeof r.amount?.currency!=='string'||!/^[a-z]{3}$/i.test(r.amount.currency)||!Number.isFinite(r.amount.value))throw Error('缺少金额或币种')
         value=r.amount.currency.toUpperCase()+' '+r.amount.value
       }else if(type==='organization.usage.completions.result'){
         if(![r.input_tokens,r.output_tokens,r.num_model_requests].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('缺少用量字段')
         const cached=r.input_cached_tokens,written=r.input_cache_write_tokens
         if([cached,written].some(n=>n!=null&&(!Number.isSafeInteger(n)||n<0||n>r.input_tokens))||
            (cached??0)>r.input_tokens-(written??0))throw Error('缓存读取与写入须为非负整数，合计不能超过输入总量')
         value='输入 '+r.input_tokens+' · 输出 '+r.output_tokens+' tokens · '+r.num_model_requests+' 次请求'
         if(cached!=null||written!=null)
           value+=' · 输入已含缓存读取 '+(cached??'未知')+'、写入 '+(written??'未知')+' tokens'
       }else throw Error('仅支持 Costs 或 Completions Usage')
       rows.push({period,value})
       if(rows.length>200)throw Error('每页最多 200 条，请缩短查询范围')
     }
   }
   if(!rows.length)throw Error('此页无明细，无法判断是否为零')
   return {title:kind==='organization.costs.result'?'OpenAI API 费用':'OpenAI API 用量',source:'OpenAI 格式文件 · 未验证来源 · 本页明细'+(page.has_more?' · 仍有后页':''),rows}
 }
 function manual(input){
   const {title,amount,currency,cycle,renew}=input
   if(!title||title.length>32||!['每月','每年','周期未知'].includes(cycle))throw Error('请填写订阅名称和周期')
   if(amount&&(!/^(0|[1-9]\d{0,8})(\.\d{1,6})?$/.test(amount)||!/^[A-Za-z]{3}$/.test(currency)))throw Error('请填写非负金额和三字母币种')
   if(renew&&(!/^\d{4}-\d\d-\d\d$/.test(renew)||!Number.isFinite(Date.parse(renew))||new Date(renew).toISOString().slice(0,10)!==renew))throw Error('续费日期无效')
   return {title:'订阅 · '+title,source:'手动记录',rows:[{period:cycle+' · 下次续费 '+(renew||'未知'),value:amount?currency.toUpperCase()+' '+amount:'价格未知'}]}
 }
 function allowance({title,hours,remaining,reset},now=Date.now()){
   const end=new Date(reset).getTime()
   if(!title||title.length>32||!/^([1-9]\d{0,2}|1\d{3})$/.test(hours)||Number(hours)>1000||
      !/^(0|[1-9]\d?|100)$/.test(remaining)||!Number.isFinite(end)||end<=now||end-now>Number(hours)*3600000)
     throw Error('请填名称、1–1000 小时窗口、0–100 整数余额和窗口内的未来重置时间')
   return {title:'额度 · '+title,source:'手动读数 · 未连接供应商',reset:end,remaining:Number(remaining),
     rows:[{period:hours+' 小时 · '+new Date(end).toLocaleString()+' 重置',value:'记录时剩余 '+remaining+'%'}]}
 }
 function renewal(item,now=Date.now()){
   if(!item.title?.startsWith('订阅 · ')||item.source!=='手动记录')return null
   const row=item.rows?.[0]
   const match=/^(每月|每年|周期未知) · 下次续费 (未知|[0-9]{4}-[0-9]{2}-[0-9]{2})$/.exec(row?.period)
   if(!match)return {text:' · 续费信息待核对',soon:false}
   const [,cycle,date]=match
   const price=' · '+row.value+' · '+cycle
   const due=Date.parse(date)
   if(!Number.isFinite(due)||new Date(due).toISOString().slice(0,10)!==date)return {text:price+' · 续费日未知',soon:false}
   // Compare local calendar days without assuming every day spans exactly 24 hours.
   const d=new Date(now)
   const days=(due-Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()))/86400000
   const status=days<0?'日期已过，扣款未知':days===0?'今天续费':days===1?'明天续费':days+' 天后续费'
   return {text:price+' · 手填 '+date+'（'+status+'）',soon:days>=0&&days<=7,days}
 }
 function reschedule(records,item,date,now=Date.now()){
   const matches=records.filter(r=>r.id===item.id)
   const row=item.rows?.[0]
   const period=/^(每月|每年|周期未知) · 下次续费 (未知|[0-9]{4}-[0-9]{2}-[0-9]{2})$/.exec(row?.period)
   if(!item.id||matches.length!==1||JSON.stringify(matches[0])!==JSON.stringify(item)||!renewal(item)||!period||item.rows.length!==1)
     throw Error('订阅已变化，请重新核对')
   if(!date||date===period[2])throw Error('请选择不同的续费日')
   const updated=manual({title:item.title.slice('订阅 · '.length),cycle:period[1],renew:date})
   const next={...item,time:now,rows:[{...row,period:updated.rows[0].period}]}
   if(conflicts(next,records)==='duplicate')throw Error('同一范围已有相同记录')
   return records.map(r=>r.id===item.id?next:r)
 }
 function category(item,now=Date.now()){
   if(item.reset)return 'windows'
   const due=renewal(item,now)
   if(!due)return 'api'
   if(due.soon)return 'soon'
   return due.days===undefined?'unknown':due.days<0?'past':'later'
 }
 function windowLabel(item,now=Date.now()){
   return item.reset?(now>=item.reset?' · 已过重置时间，当前未知':' · 手填剩余 '+item.remaining+'%'):''
 }
 function readings(records,now=Date.now()){
   const labels=new Map(),groups=new Map()
   for(const item of records){
     const hours=/^([1-9]\d{0,3}) 小时 · /.exec(item.rows?.[0]?.period)?.[1]
     if(!hours||!item.reset||!item.title.startsWith('额度 · ')||!Number.isInteger(item.remaining))continue
     const key=JSON.stringify([item.title,item.scope,hours,item.reset])
     const group=groups.get(key)||[]
     group.push(item)
     groups.set(key,group)
   }
   for(const group of groups.values()){
     group.sort((a,b)=>b.time-a.time)
     for(const [i,item] of group.entries()){
       const stamp=new Date(item.time).toLocaleString()
       const delta=item.remaining-group[1]?.remaining
       const history=i>0||now>=item.reset||item.time>now
       const trend=!history&&group.length>1&&group[1].time<item.time?
         ' · 较上次 '+(delta>0?'+':'')+delta+' 个百分点':''
       const when=item.time>now?'记录时间异常，当前未知':now>=item.reset?'已过重置时间，当前未知':i?'历史读数':'最新手填读数'
       labels.set(item,' · '+when+' · '+stamp+' 记录时剩余 '+item.remaining+'%'+trend+' · '+item.rows[0].period)
     }
   }
   return labels
 }
 function ledger($){
   const key='usageLedger.v1',out=$('costStatus'),list=$('costList'),file=$('costFile')
   let preview=null,seq=0,baseline
   const field=id=>$(id).value.trim()
   function read(){
     const rows=JSON.parse(localStorage.getItem(key)||'[]')
     if(!Array.isArray(rows)||rows.length>30)throw Error('本地账目格式异常')
     return rows
   }
   function describe(item){
     return [item.title+' · '+item.scope,item.source,'记录于 '+new Date(item.time).toLocaleString(),
       ...item.rows.map((r,i)=>(i+1)+'. '+r.value+'\n'+r.period)].join('\n')
   }
   const counters=new Map(),filter=$('costFilter')
   function filterList(){
     let visible=0
     const now=Date.now()
     for(const [label,item] of counters){
       const hide=filter.value!=='all'&&category(item,now)!==filter.value
       label.parentElement.hidden=hide
       if(!hide)visible++
     }
     const line='显示 '+visible+' / '+counters.size+' 条'
     if($('costCount').textContent!==line)$('costCount').textContent=line
   }
   filter.onchange=filterList
   function tick(){
     const labels=readings([...counters.values()])
     for(const [node,item] of counters)if(item.reset||item.source==='手动记录')updateLabel(node,item,labels)
     filterList()
   }
   function updateLabel(node,item,labels){
     const due=renewal(item)
     const text=item.title+' · '+item.scope+(due?.text??labels.get(item)??windowLabel(item))
     if(node.textContent!==text)node.textContent=text
     node.classList.toggle('low',!!due?.soon)
   }
   function render(){
     counters.clear()
     list.replaceChildren()
     try{
       const records=read(),labels=readings(records)
       for(const item of records){
         const block=document.createElement('details'),label=document.createElement('summary')
         updateLabel(label,item,labels)
         counters.set(label,item)
         const detail=document.createElement('pre'),remove=document.createElement('button')
         detail.textContent=describe(item)
         remove.textContent='移除此记录'
         remove.onclick=()=>{
           if(!confirm('仅移除 Pane 中这条本地记录？'))return
           try{
             const records=read(),matches=records.filter(row=>row.id===item.id)
             if(matches.length!==1||JSON.stringify(matches[0])!==JSON.stringify(item))throw Error()
             localStorage.setItem(key,JSON.stringify(records.filter(row=>row.id!==item.id)))
             clear()
             render()
           }catch{out.textContent='未能移除记录'}
         }
         block.append(label,detail)
         if(renewal(item)){
           const date=document.createElement('input'),change=document.createElement('button'),message=document.createElement('p')
           date.type='date'
           date.setAttribute('aria-label','新续费日')
           message.setAttribute('role','status')
           change.textContent='更新续费日…'
           change.onclick=()=>{
             try{
               const records=read(),next=reschedule(records,item,date.value)
               if(!confirm(describe(item)+'\n新续费日 '+date.value+'\n只更新本地记录，不确认扣款或操作实际订阅。'))return
               if(JSON.stringify(read())!==JSON.stringify(records))throw Error('账目已变化，请重新核对')
               localStorage.setItem(key,JSON.stringify(next))
               clear();render()
             }catch(e){message.textContent=e.message}
           }
           block.append(date,change,message)
         }
         block.append(remove);list.append(block)
       }
       filterList()
       if(!list.children.length)list.textContent='暂无本地记录'
     }catch{out.textContent='无法读取本地记录'}
   }
   function clear(){
     seq++;preview=null;$('costSave').hidden=true;out.textContent=''
   }
   for(const id of ['costScope','planName','planPrice','currency','cycle','renew','costFile','windowHours','windowLeft','windowReset'])$(id).oninput=clear
   function review(item){
     const scope=field('costScope')||'范围未知'
     preview={...item,scope,id:crypto.randomUUID(),time:Date.now()}
     baseline=read()
     const match=conflicts(preview,baseline)
     if(match==='duplicate'){preview=null;out.textContent='同一范围已有相同记录';return}
     out.textContent=(match==='overlap'?'同一范围已有时间重叠的明细，可能重复。请核对范围和时间。\n':'')+'待保存 · '+describe(preview)
     $('costSave').hidden=false
   }
   $('windowReview').onclick=()=>{
     clear()
     try{review(allowance({title:field('planName'),hours:field('windowHours'),remaining:field('windowLeft'),reset:field('windowReset')}))}
     catch(e){out.textContent=e.message}
   }
   $('planReview').onclick=()=>{
     clear()
     try{review(manual({title:field('planName'),amount:field('planPrice'),currency:field('currency'),cycle:field('cycle'),renew:field('renew')}))}
     catch(e){out.textContent=e.message}
   }
   file.onchange=async()=>{
     clear()
     const id=seq,f=file.files[0]
     file.value=''
     if(!f)return
     if(f.size>1048576){out.textContent='请选择 1 MB 以内的 JSON';return}
     try{
       const raw=await f.text()
       if(id!==seq)return
       let page
       try{page=JSON.parse(raw)}catch{throw Error('JSON 格式无效')}
       review(importPage(page))
     }catch(e){if(id===seq)out.textContent=e.message}
   }
   $('costSave').onclick=()=>{
     if(!preview)return
     try{
       if(preview.reset&&preview.reset<=Date.now())throw Error('已过重置时间，请重新记录')
       const records=read()
       if(JSON.stringify(records)!==JSON.stringify(baseline))throw Error('账目已变更，请重新预览')
       if(records.length>=30)throw Error('已达 30 项，请先移除旧记录')
       const match=conflicts(preview,records)
       if(match==='duplicate')throw Error('同一范围已有相同记录')
       if(match==='overlap'&&!confirm('同一范围的明细时间重叠，可能重复。仍要分开保存这两份记录吗？'))return
       if(JSON.stringify(read())!==JSON.stringify(records))throw Error('本地记录已变化，请重新核对')
       localStorage.setItem(key,JSON.stringify([preview,...records]))
       clear();render();out.textContent='已保存在本机'
     }catch(e){out.textContent=e.message}
   }
   window.addEventListener('storage',e=>{
     if(!$('quotaBox').open||e.storageArea!==localStorage||(e.key!==key&&e.key!==null))return
     clear()
     render()
     out.textContent='其他窗口已更新账目，请重新预览后再保存'
   })
   return {open:render,tick,close(){filter.value='all';$('costCount').textContent='';counters.clear();clear();$('costForm').reset();$('costForm').parentElement.open=false;list.replaceChildren()}}
 }
 function attach($,api){
   const costs=$('costForm')?.reset?ledger($):null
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
     const fresh=data.status==='ok'&&now>=data.updatedAt&&now-data.updatedAt<600000
     function show(id,text){
       const node=$(id)
       node.textContent=fresh?text:''
       node.hidden=!node.textContent
     }
     show('codexPlan','当前套餐 · '+(data.plan??'未知')+'（Codex CLI）')
     show('codexCredits','Codex Credits · '+(data.credits??'未知')+'（独立于订阅百分比和 API 账单）')
     show('codexLimits',data.limitNotice?'服务限制 · '+data.limitNotice+'。请到 Codex 核对，剩余百分比不保证可调用。':'')
     const cap=data.spend
     let spend=''
     if(cap){
       const limit=cap.limit==='unlimited'?'未设上限':'上限 '+cap.limit+' '+cap.unit+' · 剩余 '+(cap.left==null?'未知':cap.left+'%')
       spend=cap.reset<=now?'个人支出周期已结束，请刷新':'个人支出 · 已用 '+cap.used+' '+cap.unit+' · '+limit+' · '+new Date(cap.reset).toLocaleString()+' 重置'
     }
     show('codexSpend',spend)
     const grants=data.resets
     let resetInfo=''
     if(grants){
       resetInfo='可用重置次数 · '+grants.count+'（只读）'
       if(grants.expiry&&grants.expiry<=now)resetInfo='重置次数明细已过期，请刷新'
       else if(grants.expiry)resetInfo+=' · 已知最早到期 '+new Date(grants.expiry).toLocaleString()
       else if(grants.complete)resetInfo+=' · 无到期日'
       if(grants.count&&!grants.complete)resetInfo+=' · 明细不完整'
     }
     show('codexResetCredits',resetInfo)
     const others=(data.models||[]).map(model=>{
       const readings=view({status:data.status,updatedAt:data.updatedAt,windows:model.windows},now)
       return model.id+' · '+readings.filter(r=>r.label!=='未知').map(r=>r.title+' '+r.label+'（'+r.detail+'）').join(' · ')
     }).filter(row=>!row.endsWith(' · '))
     show('codexBuckets',others.length?'其他独立额度（最多 8 项，不合计）\n'+others.join('\n'):'')
     const count=rows.filter(r=>r.label!=='未知').length
     $('quotaStatus').textContent=data.status==='ok'?
       (count===2?'已更新':count?'部分窗口未知':fresh?'常规窗口未知或已重置':'数据已过期')+(fresh&&data.restricted?' · 常规用量受限':''):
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
     
     costs?.open()
     box.showModal()
     render()
     tick=setInterval(()=>{
       if(!box.open||document.hidden)return
       costs?.tick()
       if(!busy&&poll.checked&&data.connected&&Date.now()>=next)request('refresh')
       else if(data.status==='ok'||last)render()
     },1000)
   }
   start.onclick=()=>request(data.connected?'refresh':'connect')
   stop.onclick=disconnect
   $('quotaClose').onclick=()=>box.close()
   box.onclose=()=>{clearInterval(tick);disconnect();costs?.close()}
 }
 return {readings,category,reschedule,view,attach,importPage,conflicts,renewal,manual,allowance,windowLabel}
})()
if(typeof module!=='undefined')module.exports=paneQuota
else paneQuota.attach($,api)
