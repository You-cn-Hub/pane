'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const hash=x=>crypto.createHash('sha256').update(x).digest('hex')
const clean=(x,n=200)=>String(x||'').replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n)
async function windows(enable){
 const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const args=['-NoProfile','-NonInteractive','-STA','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'notifications.ps1')]
 if(enable)args.push('-Enable')
 const {stdout}=await exec(exe,args,{windowsHide:true,encoding:'utf8',timeout:enable?60000:18000})
 const data=JSON.parse(stdout)
 if(data.denied||!Array.isArray(data.items))throw Error('access')
 return data.items
}
function account(input){
 const email=clean(input?.email,320),host=clean(input?.host,253).toLowerCase(),pass=input?.pass
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!/^([a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/.test(host)||typeof pass!=='string'||!pass||pass.length>512||/[\r\n\0]/.test(pass))throw Error('请检查邮箱、IMAP 服务器和授权码')
 return {id:hash(email.toLowerCase()),email,host,pass}
}
async function mail(a,Client=require('imapflow').ImapFlow){
 const client=new Client({host:a.host,port:993,secure:true,tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},
   auth:{user:a.email,pass:a.pass},logger:false,disableAutoIdle:true,disableCompression:true,
   connectionTimeout:12000,greetingTimeout:12000,socketTimeout:15000})
 client.on('error',()=>{})
 let timer
 try{
   const read=async()=>{
     await client.connect()
     const box=await client.mailboxOpen('INBOX',{readOnly:true})
     const ids=await client.search({seen:false},{uid:true})
     if(!Array.isArray(ids))throw Error('search')
     if(!ids.length)return []
     const rows=await client.fetchAll(ids.slice(-50),{uid:true,envelope:true,internalDate:true},{uid:true})
     return rows.map(m=>{
       const from=m.envelope?.from?.[0]||{}
       return {key:String(box.uidValidity)+'-'+m.uid,time:+new Date(m.internalDate),
         source:from.name||from.address||'未知发件人',title:m.envelope?.subject||'（无主题）',detail:from.name?from.address:''}
     })
   }
   return await Promise.race([read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),30000)})])
 }finally{clearTimeout(timer);client.close()}
}
function windowsStorage(){
 const run=(op,input)=>{
   const result=require('node:child_process').spawnSync(path.join(__dirname,'InboxStorage.exe'),[op],
     {windowsHide:true,shell:false,timeout:4000,input,maxBuffer:1024*1024})
   if(result.status!==0||!result.stdout?.length)throw Error('无法使用 Windows 用户加密存储')
   return result.stdout
 }
 return {encryptString:text=>run('save',Buffer.from(text)),decryptString:bytes=>run('load',bytes).toString('utf8'),isEncryptionAvailable:()=>true}
}
const webmail=new Map([
 ['imap.gmail.com','https://mail.google.com/mail/'],
 ['imap.qq.com','https://mail.qq.com/'],['imap.163.com','https://mail.163.com/'],
 ['imap.126.com','https://mail.126.com/'],['outlook.office365.com','https://outlook.office.com/mail/'],
 ['imap.mail.yahoo.com','https://mail.yahoo.com/'],['imap.mail.me.com','https://www.icloud.com/mail/']
])
async function openSource({appId,host}){
 if(host){
   const url=webmail.get(host)
   if(!url)throw Error('暂不支持此邮箱的网页入口，请手动打开邮箱')
   try{await require('electron').shell.openExternal(url);return}
   catch{throw Error('无法打开邮箱网页，请检查默认浏览器')}
 }
 const windows=require('./windows.cjs')
 const source='shell:AppsFolder\\'+appId
 if(!windows.valid('store',source))throw Error('无法核对应用入口，请手动打开来源')
 const match=(await windows.catalog('store')).find(r=>r.source===source)
 if(!match)throw Error('开始菜单中没有匹配的应用，请手动打开来源')
 await windows.open(match)
}
function create({dir,safeStorage,legacy,launch=openSource,onChange=()=>{},local=windows,fetchMail=mail,now=Date.now}){
 const opening=new Set(),targets=new WeakMap()
 const file=path.join(dir,legacy?'sources.user.bin':'sources.bin')
 const source=legacy&&!fs.existsSync(file)?path.join(dir,'sources.bin'):file
 let prefs={local:false,accounts:[],read:[]},locked=false,closed=false,editing=false
 if(fs.existsSync(source)){
   try{
     const p=JSON.parse((source===file?safeStorage:legacy).decryptString(fs.readFileSync(source)))
     if(!Array.isArray(p.read)||!Array.isArray(p.accounts)||typeof p.local!=='boolean')throw Error()
     prefs={local:p.local,accounts:p.accounts.map(account),read:p.read,excluded:Array.isArray(p.excluded)?p.excluded.filter(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)):[]}
   }catch{locked=true}
 }
 function save(next){
   if(locked||!safeStorage.isEncryptionAvailable())throw Error('无法使用本机加密存储，未保存更改')
   fs.mkdirSync(dir,{recursive:true})
   const tmp=file+'.'+crypto.randomUUID()+'.new'
   const encrypted=safeStorage.encryptString(JSON.stringify(next))
   const fd=fs.openSync(tmp,'wx',0o600)
   try{
     try{fs.writeFileSync(fd,encrypted);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
     fs.renameSync(tmp,file)
   }catch(error){
     fs.unlinkSync(tmp)
     throw error
   }
   prefs=next
 }
 // Upgrade only after the old profile successfully opened and validated the source.
 if(source!==file&&!locked&&fs.existsSync(source)){
   try{fs.writeFileSync(file,safeStorage.encryptString(JSON.stringify(prefs)),{flag:'wx'})}
   catch{locked=true;prefs={local:false,accounts:[],read:[]}}
 }
 const feeds=new Map(),jobs=new Map()
 function active(id){return id==='windows'?prefs.local:prefs.accounts.some(a=>a.id===id)}
 function snapshot(){
   const read=new Set(prefs.read)
   const excluded=new Set(prefs.excluded),sources=new Map()
   const visible=item=>{
     const appId=targets.get(item)
     if(!appId)return true
     const key=hash(appId),enabled=!excluded.has(key)
     sources.set(key,{id:key,name:item.source,enabled})
     return enabled
   }
   const items=[...feeds.values()].flatMap(f=>f.items).filter(visible).sort((a,b)=>b.time-a.time).map(i=>({...i,read:read.has(i.id)}))
   const status=id=>({updated:feeds.get(id)?.updated||0,error:feeds.get(id)?.error||'',loading:jobs.has(id)})
   return {locked,local:prefs.local,sources:[...sources.values()],excluded:excluded.size,windows:status('windows'),accounts:prefs.accounts.map(({id,email,host})=>({id,email,host,...status(id)})),items}
 }
 function emit(){if(!closed)onChange(snapshot())}
 function set(id,rows){
   const items=rows.map(r=>({
     id:hash(JSON.stringify([id,r.key,r.time,r.title])),origin:id,kind:id==='windows'?'local':'mail',
     time:Number.isFinite(r.time)?r.time:now(),source:clean(r.source,90)||'Windows',title:clean(r.title),detail:clean(r.detail,280)
   }))
   if(id==='windows')items.forEach((item,i)=>targets.set(item,typeof rows[i].appId==='string'?rows[i].appId:''))
   feeds.set(id,{items,updated:now(),checked:now()})
 }
 function sync(a,enable=false){
   const id=a?.id||'windows'
   if(jobs.has(id))return jobs.get(id)
   const job=Promise.resolve().then(async()=>{
     try{
       const rows=await (a?fetchMail(a):local(enable))
       if(!closed&&active(id)&&jobs.get(id)===job)set(id,rows)
     }catch{
       if(!closed&&active(id)&&jobs.get(id)===job)feeds.set(id,{checked:now(),items:feeds.get(id)?.items||[],updated:feeds.get(id)?.updated||0,error:a?'同步失败，请检查网络、IMAP 服务和授权码':'无法读取通知，请在 Windows 隐私设置中允许通知访问'})
     }finally{if(jobs.get(id)===job){jobs.delete(id);emit()}}
   })
   jobs.set(id,job);emit();return job
 }
 function refresh(force=false){
   const pending=[]
   for(const a of [...(prefs.local?[null]:[]),...prefs.accounts]){
     const id=a?.id||'windows',previous=feeds.get(id)
     const delay=previous?.error?(a?900000:120000):(a?120000:30000)
     if(force||!previous||now()-previous.checked>=delay-500)pending.push(sync(a))
   }
   return Promise.all(pending)
 }
 async function action(op,value){
   if(op==='list')return snapshot()
   if(op==='refresh'){await refresh(true);return snapshot()}
   if(locked)throw Error('本机无法解密已有绑定，未覆盖原文件')
   if(op==='source'){
     if(!prefs.local||!snapshot().sources.some(s=>s.id===value?.id)||typeof value.enabled!=='boolean')throw Error('请刷新后重新选择应用')
     const excluded=new Set(prefs.excluded)
     if(value.enabled)excluded.delete(value.id)
     else excluded.add(value.id)
     save({...prefs,excluded:[...excluded]})
     emit();return snapshot()
   }
   if(op==='resetSources'){
     save({...prefs,excluded:[]})
     emit();return snapshot()
   }
   if(op==='open'){
     if(closed||typeof value!=='string'||opening.has(value))throw Error('消息不可用或正在打开')
     const find=()=>{
       const row=[...feeds.values()].flatMap(f=>f.items).find(r=>r.id===value)
       const target=targets.get(row)
       return target&&prefs.excluded?.includes(hash(target))?undefined:row
     }
     const item=find()
     if(!item)throw Error('消息已失效，请刷新')
     const host=prefs.accounts.find(a=>a.id===item.origin)?.host
     const appId=targets.get(item)
     if(item.kind==='mail'?!host:!appId)throw Error('无法核对来源，请手动打开')
     opening.add(value)
     try{
       await launch(host?{host}:{appId})
       const current=find()
       if(closed||!current||targets.get(current)!==appId||prefs.accounts.find(a=>a.id===item.origin)?.host!==host)
         throw Error('来源已变化，未更新已读状态')
       if(!prefs.read.includes(value)){
         try{return await action('read',[value])}
         catch{throw Error('已请求打开来源，但未保存已读状态。请检查本机存储后筛选目标消息再标为已读')}
       }
       return snapshot()
     }finally{opening.delete(value)}
   }
   if(op==='read'){
     if(!Array.isArray(value)||value.length>400)throw Error('无效选择')
     const ids=new Set(snapshot().items.map(i=>i.id))
     save({...prefs,read:[...new Set([...prefs.read,...value.filter(id=>ids.has(id))])].slice(-2000)})
   }else if(op==='bind'){
     if(editing)throw Error('请等待当前绑定完成')
     const a=account(value)
     if(!active(a.id)&&prefs.accounts.length>=5)throw Error('最多绑定 5 个邮箱')
     editing=true
     try{
       let rows
       try{rows=await fetchMail(a)}catch{throw Error('连接失败，未保存。请检查服务器、IMAP 开关和应用专用授权码')}
       if(closed)throw Error('已退出')
       save({...prefs,accounts:[...prefs.accounts.filter(x=>x.id!==a.id),a]})
       jobs.delete(a.id);set(a.id,rows)
     }finally{editing=false}
   }else if(op==='remove'||op==='local'){
     const id=op==='local'?'windows':value
     if(op==='remove'&&(editing||!prefs.accounts.some(a=>a.id===id)))throw Error('请稍后重试')
     const enable=op==='local'&&value===true
     save(op==='local'?{...prefs,local:enable}:{...prefs,accounts:prefs.accounts.filter(a=>a.id!==id)})
     if(enable)await sync(null,true)
     else{jobs.delete(id);feeds.delete(id)}
   }else throw Error('无效操作')
   emit();return snapshot()
 }
 return {action,refresh,close(){closed=true;feeds.clear();jobs.clear()}}
}
module.exports={create,account,mail,windowsStorage,openSource}
