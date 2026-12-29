const path=require('node:path')
const call=require('node:util').promisify(require('node:child_process').execFile)
async function native(exe,key){
 const args=key?[exe,key]:[exe]
 const {stdout}=await call(path.join(__dirname,'Focus.exe'),args,{timeout:2500,windowsHide:true})
 return stdout.trim().split(/\r?\n/).filter(Boolean).map(line=>{
   const [id,title]=line.split(' ')
   return {id,title:Buffer.from(title,'base64').toString().replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').replaceAll('&','&&')}
 })
}
async function activate(r,ask,launch,probe=native){
 if(r.args||!r.exe||(r.cwd&&path.win32.dirname(r.exe).toLowerCase()!==r.cwd.toLowerCase()))return launch(r)
 let rows
 try{rows=await probe(r.exe)}catch{return launch(r)}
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
 try{await probe(r.exe,item.id)}catch{throw Error('无法切回该窗口，请重新选择或按住 Shift 单击新开。')}
}
module.exports={activate,native}
