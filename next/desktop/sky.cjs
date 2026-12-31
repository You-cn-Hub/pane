'use strict'
const path=require('node:path')
const fs=require('node:fs')
const {execFile}=require('node:child_process')
const {LocalCommands,folders}=require('./opensky/commands')
const names={desktop:'桌面',downloads:'下载',documents:'文档',pictures:'图片',videos:'视频',calculator:'计算器',notepad:'记事本'}
const tools={calculator:'calc.exe',notepad:'notepad.exe'}
function plan(input,rows=[]){
 if(typeof input!=='string'||input.length>160||/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(input))return
 if(input.toWellFormed()!==input)return
 const raw=input.trim().replace(/[。！]$/,'')
 if(!raw)return
 if(/^(识别控件|识别指针下的控件|inspect control)$/i.test(raw))return {kind:'inspect',title:'识别指针下的控件',detail:'确认后 3 秒内移到目标控件。只在本机读取控件名称，不截图、不点击。'}
 const target=/^(?:打开|启动|開啟|打開|open +)\s*(.+)$/i.exec(raw)?.[1]
 const alias=Object.keys(names).find(k=>names[k]===target?.replace(/文件夹$/,''))
 const normalized=alias?'open '+alias:raw.replace(/^(?:显示标签|标注|标签)\s*/,'label ')
 const step=new LocalCommands().match(normalized,'zh')
 if(step?.action==='label'&&step.text.trim())return {kind:'label',title:'显示桌面标签',detail:step.text.trim()}
 if(step?.action==='open'){
   const key=step.text
   if(folders.includes(key)||Object.hasOwn(tools,key))return {kind:'system',key,title:'打开'+names[key],detail:folders.includes(key)?'Windows 用户目录 · '+names[key]:'Windows 系统工具 · '+tools[key]}
 }
 if(!target)return
 const matches=rows.filter(a=>a.sceneReady&&a.name.toLowerCase()===target.toLowerCase())
 if(matches.length!==1)return
 const a=matches[0]
 return {kind:'app',id:a.id,title:'打开 '+a.name,detail:a.exe}
}
// Parse the complete list first. Never run the prefix of an invalid request.
function sequence(input,rows){
 if(typeof input!=='string'||input.length>320||/[\x00-\x1f]/.test(input))return
 const parts=input.trim().split(/\s*(?:[;；]|[，,]?\s*(?:然后|接着|最后)|[，,]\s*再|,?\s+then\s+)\s*/i)
 if(parts.length===1)return plan(input,rows)
 if(parts.length>6)return
 const steps=[]
 for(const [i,part] of parts.entries()){
   const raw=i===0?part.replace(/^先(?=打开|启动|标注)/,''):part
   const delay=/^(?:等待|等)\s*([1-5])\s*秒$/.exec(raw)
   if(delay&&i>0&&i<parts.length-1){
     steps.push({kind:'wait',ms:Number(delay[1])*1000,title:'等待 '+delay[1]+' 秒',detail:''})
     continue
   }
   const step=plan(raw,rows)
   if(!step||step.kind==='inspect')return
   steps.push(step)
 }
 const detail=steps.map((s,i)=>(i+1)+'  '+s.title+(s.detail?' · '+s.detail:'')).join('\n')
 return {kind:'sequence',steps,title:'确认 '+steps.length+' 步本机操作',detail}
}
function helper(mode,signal){
 if(!['voice','inspect'].includes(mode))throw Error()
 const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const code=fs.readFileSync(path.join(__dirname,'sky.ps1'),'utf8')
 return new Promise((resolve,reject)=>{
   const child=execFile(exe,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],
     {windowsHide:true,timeout:mode==='voice'?12000:7000,maxBuffer:16384,signal,env:{...process.env,PANE_ACTION:mode}},
     (error,out)=>{
       if(error)return reject(Error(mode==='voice'?'无法使用本机语音，请检查 Windows 语音识别和麦克风权限':'无法识别此控件'))
       try{resolve(JSON.parse(out))}catch{reject(Error('未取得本机结果'))}
     })
   child.stdin.end()
 })
}
function install({ipcMain,app,screen,BrowserWindow,shell,fromBar,apps,launcher,dialog,blocked,ocr}){
 const startOCR=ocr||require('./sky-ocr.cjs').register({ipcMain,app,screen,BrowserWindow,clipboard:require('electron').clipboard})
 let ready,task,overlay
 function stop(){
   ready=null
   task?.abort()
   if(overlay&&!overlay.isDestroyed())overlay.destroy()
   overlay=null
 }
 function mark(text,point){
   const area=screen.getDisplayNearestPoint(point).workArea
   const width=Math.min(area.width,356),height=96
   const x=Math.round(Math.max(area.x,Math.min(point.x-width/2,area.x+area.width-width)))
   const y=Math.round(Math.max(area.y,Math.min(point.y+24,area.y+area.height-height)))
   const w=overlay=new BrowserWindow({x,y,width,height,show:false,frame:false,transparent:true,focusable:false,
     alwaysOnTop:true,skipTaskbar:true,resizable:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
   w.setIgnoreMouseEvents(true)
   const close=()=>{if(!w.isDestroyed())w.destroy()}
   w.loadFile(path.join(__dirname,'sky-label.html'),{hash:encodeURIComponent(text.slice(0,140))}).then(()=>{
     if(!w.isDestroyed()){w.showInactive();setTimeout(close,4500)}
   }).catch(close)
 }
 ipcMain.handle('sky',async(e,op,input)=>{
   if(!fromBar(e))return {error:'仅限 Dock'}
   if(op==='stop'){stop();return {}}
   if(task||blocked())return {error:'正在处理其他操作'}
   if(op==='preview'){
     ready=null
     const p=sequence(input,apps.list())
     if(!p)return {error:'未匹配。最多 6 步，用「然后」分隔。识别控件请单独使用。'}
     ready={input,p,frame:e.senderFrame}
     return {title:p.title,detail:p.detail,kind:p.kind}
   }
   if(!e.sender.isFocused())return {error:'请在 Dock 中确认'}
   const current=ready
   ready=null
   const job=task=new AbortController()
   try{
     if(op==='propose'){
       const result=await require('./sky-plan.cjs').propose(input,job.signal,options=>dialog.showMessageBox(options))
       if(result.cancelled)return {cancelled:true}
       const proposed=sequence(result.text,apps.list())
       if(!proposed)return {error:'方案中有应用未收录、重名或待核对。没有执行操作。'}
       return {text:result.text,proposed:true}
     }
     if(op==='ocr'){
       if(overlay&&!overlay.isDestroyed())overlay.destroy()
       await startOCR()
       return {done:'已开始框选'}
     }
     if(op==='voice'){
       const data=await helper('voice',job.signal)
       if(job.signal.aborted)return {error:'已停止'}
       return data.text?{text:data.text}:{error:'没有听清，请重试或输入文字'}
     }
     if(op!=='execute'||!current||current.input!==input||current.frame!==e.senderFrame)return {error:'请重新预览'}
     const p=current.p
     const steps=p.steps||[p]
     const multi=steps.length>1
     let completed=0
     for(const [i,step] of steps.entries()){
       try{
         if(i)await require('node:timers/promises').setTimeout(600,undefined,{signal:job.signal})
         if(job.signal.aborted||!fromBar(e)||blocked())throw Error('已停止')
         if(JSON.stringify(sequence(input,apps.list()))!==JSON.stringify(p))throw Error('目标已变化，请重新预览')
         if(multi)e.sender.send('sky-progress',i+1,steps.length,step.title)
         const state=await executeOne(step)
         if(state?.error)throw Error(state.error)
         if(!multi)return state
         completed++
       }catch(err){
         const reason=job.signal.aborted?'已停止':/^[一-鿿]/.test(err.message)?err.message:'执行失败'
         return {error:multi?reason+' · 已完成 '+completed+'/'+steps.length+' 步，后续未执行':reason}
       }
     }
     return {done:'已完成全部 '+completed+' 步本机操作'}
     async function executeOne(p){
       if(p.kind==='wait'){
         await require('node:timers/promises').setTimeout(p.ms,undefined,{signal:job.signal})
         return
       }
       if(overlay&&!overlay.isDestroyed())overlay.destroy()
       if(p.kind==='inspect'){
         const data=await helper('inspect',job.signal)
         if(job.signal.aborted||!data.text)return {error:'未识别到可读控件，密码框和编辑框已排除'}
         mark(data.text,screen.getCursorScreenPoint())
         return {done:'已在本机显示控件名称'}
       }
       if(p.kind==='label'){
         const a=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
         mark(p.detail,{x:a.x+a.width/2,y:a.y+a.height*.32})
       }else if(p.kind==='system'){
         const file=folders.includes(p.key)?app.getPath(p.key):path.join(process.env.SystemRoot,'System32',tools[p.key])
         if(await shell.openPath(file))return {error:'系统未能打开目标'}
       }else if(p.kind==='app'){
         const r=apps.get(p.id)
         if(!r||r.review||r.args||r.exe!==p.detail||!path.isAbsolute(r.exe)||!r.exe.toLowerCase().endsWith('.exe'))return {error:'请先在软件页核对目标'}
         const result=await launcher.activate(r,opts=>dialog.showMessageBox(opts),launcher.launch,undefined,'start')
         if(result===false)return {error:'已取消'}
       }else return {error:'暂不支持此指令'}
       return {done:p.title+' · 已执行'}
     }
   }catch(err){return {error:job.signal.aborted?'已停止':/^[一-鿿]/.test(err.message)?err.message:'操作失败，请检查目标或权限'}}
   finally{task=null}
 })
 app.once('will-quit',stop)
 return stop
}
module.exports={plan,sequence,helper,install}
