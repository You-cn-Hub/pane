const path=require('node:path')
const call=require('node:util').promisify(require('node:child_process').execFile)
async function native(exe,key,action='focus'){
 const args=key?[exe,key,action]:[exe]
 const {stdout}=await call(path.join(__dirname,'Focus.exe'),args,{timeout:2500,windowsHide:true})
 return stdout.trim().split(/\r?\n/).filter(Boolean).map(line=>{
   if(line==='running')return {running:true}
   const [id,title,state,policy]=line.split(' ')
   return {id,state,safe:policy==='safe',title:Buffer.from(title,'base64').toString().replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').replaceAll('&','&&')}
 })
}
async function scan(r,probe=native){
 const rows=await probe(r.exe,'list','scan')
 if(rows.some(w=>w.running))throw Error('程序已运行，未找到可安全唤出的窗口。请使用应用托盘图标。')
 const visible=rows.filter(w=>w.state!=='hidden')
 return visible.length?visible:rows
}
async function activate(r,ask,launch,probe=native,toggle=false){
 if(r.args||!r.exe||(r.cwd&&path.win32.dirname(r.exe).toLowerCase()!==r.cwd.toLowerCase()))return launch(r)
 let rows
 if(toggle)rows=await scan(r,probe)
 else try{rows=await probe(r.exe)}catch{return launch(r)}
 if(!rows.length)return launch(r)
 let item=rows[0]
 if(rows.length>1){
   let offset=0
   for(;;){
     const slice=rows.slice(offset,offset+4)
     const buttons=['取消','新开',...slice.map((w,i)=>(i+offset+1)+' · '+w.title.slice(0,42))]
     if(rows.length>4)buttons.push(offset+4>=rows.length?'回首页':'下一页')
     const {response}=await ask({message:'选择窗口 · '+r.name,buttons,cancelId:0,defaultId:0,noLink:true,
       detail:slice.map((w,i)=>(i+offset+1)+' · '+w.title).join('\n')})
     if(response===1)return launch(r)
     if(response<2)return false
     if(response===slice.length+2){offset=offset+4>=rows.length?0:offset+4;continue}
     item=slice[response-2]
     break
   }
 }
 try{await probe(r.exe,item.id,toggle==='toggle'?'toggle':'focus')}catch{throw Error('无法切回该窗口，请重新选择或按住 Shift 单击新开。')}
}
async function manage(r,ask,probe=native){
 if(!r.exe||r.review||r.exe.toLowerCase()===process.execPath.toLowerCase())throw Error('请先核对应用入口，Pane 自身窗口请从托盘管理')
 const rows=await probe(r.exe)
 if(!rows.length)throw Error('未找到同路径的可见窗口，不会新开程序')
 const prompt=opts=>ask({...opts,defaultId:0,cancelId:0,noLink:true})
 let offset=0
 for(;;){
   const page=rows.slice(offset,offset+4)
   const buttons=['取消',...page.map((w,i)=>(i+offset+1)+' · '+w.title.slice(0,42))]
   if(rows.length>4)buttons.push(offset+4>=rows.length?'回首页':'下一页')
   const pick=await prompt({message:'管理窗口 · '+r.name,detail:r.exe+'\n'+page.map((w,i)=>(i+offset+1)+' · '+w.title).join('\n'),buttons})
   if(pick.response===0)return false
   if(pick.response===page.length+1&&rows.length>4){offset=offset+4>=rows.length?0:offset+4;continue}
   const selected=page[pick.response-1]
   if(!selected)return false
   const choice=await prompt({message:selected.title,detail:r.exe,buttons:['取消','切回','最小化','请求关闭…']})
   const action=[null,'focus','minimize','close'][choice.response]
   if(!action)return false
   if(action==='close'){
     const check=await prompt({type:'warning',message:'请求关闭这个窗口？',detail:selected.title+'\n'+r.exe+'\n请先保存工作。应用可能同时关闭其他标签页，或弹出保存提示。',buttons:['取消','请求关闭']})
     if(check.response!==1)return false
   }
   try{await probe(r.exe,selected.id,action)}catch{throw Error('窗口已变化或系统拒绝操作，请重新选择')}
   return action
 }
}
module.exports={scan,activate,native,manage}
