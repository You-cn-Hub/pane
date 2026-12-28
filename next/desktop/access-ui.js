'use strict'
;(()=>{
 const root=document.getElementById('access')
 let generation=0,data,busy=false
 function node(tag,cls='',...children){
   const el=document.createElement(tag)
   el.className=cls;el.append(...children)
   return el
 }
 const block=(...items)=>node('div','ai-block',...items)
 const row=(...items)=>node('div','ai-row',...items)
 const info=(name,desc)=>node('div','ai-info',node('strong','',name),node('small','',desc))
 const button=(label,fn,cls='')=>{
   const b=node('button',cls,label)
   b.onclick=fn;return b
 }
 function check(on){
   const el=node('input');el.type='checkbox';el.checked=on;return el
 }
 function render(...parts){
   root.replaceChildren(...parts);root.scrollTop=0
 }
 function error(msg){
   root.querySelector('p.ai-error')?.remove()
   const alert=node('p','ai-error',msg);alert.setAttribute('role','alert')
   root.prepend(alert);root.scrollTop=0
 }
 async function send(op,value,next=home){
   if(busy)return
   const epoch=generation
   busy=true;root.inert=true
   try{
     const result=await window.control.access(op,value)
     if(epoch!==generation)return
     if(result.error)return error(result.error)
     const {token,...state}=result
     data=state
     if(token)issued(token)
     else next()
   }catch{if(epoch===generation)error('操作未完成，请重新打开 AI 接口检查状态。')}
   finally{if(epoch===generation){busy=false;root.inert=false}}
 }
 function home(){
   const on=check(data.enabled)
   on.onchange=()=>{const value=on.checked;on.checked=!value;send('toggle',value)}
   const title=k=>data.tools.find(t=>t.name===k)?.title||k
   const clients=data.clients.map(c=>row(info(c.label,c.grants.map(title).join(' · ')+(c.ids.length?' · '+c.ids.length+' 个应用':'')+(c.stale?' · '+c.stale+' 项已失效':'')),
     button('编辑',()=>edit(c)),button('撤销',()=>send('revoke',c.id),'ai-error')))
   render(block(node('label','ai-row',info(data.enabled?'本机服务已开启':'启用本机服务',data.url),on)),
     node('p','',data.fault||'仅允许本机客户端连接。授权前请确认客户端会将哪些数据发送给模型。'),
     row(info('客户端授权','每个客户端使用独立密钥。撤销后密钥立即失效。'),button('添加客户端',()=>edit(),'primary')),
     clients.length?block(...clients):block(row(info('还没有客户端','添加后可选择允许 AI 使用的功能。'))),
     row(info('调用记录','仅在本机保留最近 100 条记录。'),button('查看记录',()=>send('view',null,historyPage))))
 }
 function historyPage(){
   render(row(info('最近记录','只记录时间、客户端、操作和结果。'),button('刷新',()=>send('view',null,historyPage)),button('返回',home)),
     block(...(data.log.length?data.log.map(l=>row(info(l.client,new Date(l.at).toLocaleString()),node('code','',l.tool),node('span','',l.result))):[row('暂无记录')])))
 }
 function edit(c){
   const label=node('input','ai-name');label.placeholder='客户端名称，例如 Codex';label.value=c?.label||'';label.maxLength=32
   const grants=c?.grants||['pane_status']
   const appBox=node('div','ai-apps')
   const targets=data.apps.map(a=>{
     const box=check(c?.ids.includes(a.id)||false)
     appBox.append(node('label','ai-row',box,info(a.name,a.hint)))
     return {a,box}
   })
   if(!targets.length)appBox.append(row('请先在 Pane 或 Dock 添加应用。'))
   const scopes={},rows=[]
   for(const t of data.tools){
     const input=scopes[t.name]=check(grants.includes(t.name))
     rows.push(node('label','ai-row',input,info(t.title,t.description)))
     if(t.name==='pane_launch'){
       input.onchange=()=>appBox.hidden=!input.checked
       input.onchange();rows.push(appBox)
     }
   }
   const save=()=>send('grant',{id:c?.id,label:label.value,grants:Object.keys(scopes).filter(k=>scopes[k].checked),
     targets:targets.filter(t=>t.box.checked).map(({a})=>({id:a.id,stamp:a.stamp}))})
   render(row(label,button('取消',home),button(c?'更新授权':'生成密钥',save,'primary')),block(...rows))
   label.focus()
 }
 function issued(token){
   const key=node('textarea','ai-key');key.readOnly=true;key.rows=2;key.value=token
   const copy=(title,value)=>button(title,async e=>{
     const b=e.currentTarget
     try{await navigator.clipboard.writeText(value);b.textContent='已复制'}
     catch{key.select();error('无法写入剪贴板，请手动复制密钥。')}
   })
   const config={mcpServers:{pane:{type:'http',url:data.url,headers:{Authorization:'Bearer '+token}}}}
   render(block(row(info('密钥只显示这一次','离开此页后无法找回。仅粘贴到可信客户端的私密配置中。')),
     key,row(copy('复制密钥',token),copy('复制 MCP JSON',JSON.stringify(config,null,2)),button('完成',home,'primary'))),
     block(row(info('Streamable HTTP',data.url)),row(info('请求头','Authorization 为 Bearer 加空格和密钥。'))),
     node('p','',data.enabled?'服务已开启，配置后即可连接。':'配置完成后，请返回 AI 接口开启本机服务。'))
 }
 window.showAccess=page=>{
   generation++;busy=false;root.inert=false;render()
   if(page==='access')send('view')
 }
})()
