'use strict'
const fs=require('node:fs'),path=require('node:path')
const temp=require('./temp.cjs')
const marker='--pane-send-to'
const description='Pane · 只将本地文件引用加入暂存架'
const name='Pane 暂存架.lnk'
function parse(argv){
 const index=argv.indexOf(marker)
 if(index<0)return []
 const paths=argv.slice(index+1).filter(p=>p!=='--')
 if(!paths.length||paths.length>128||paths.some(p=>typeof p!=='string'||p.length>1024||
    !/^[a-z]:\\[^\\/:*?"<>|\x00-\x1f][^/:*?"<>|\x00-\x1f]*$/i.test(p)||
    p.split('\\').some(part=>part==='.'||part==='..'||!part)))return []
 return [...new Set(paths)]
}
function integration(shell,exe,folder){
 const file=path.join(folder,name)
 const spec={target:exe,cwd:path.dirname(exe),args:marker+' --',description,icon:exe,iconIndex:0}
 let changing=false
 function state(){
   try{
     if(!/^[a-z]:\\/i.test(folder)||!fs.lstatSync(folder).isDirectory()||
        fs.realpathSync.native(folder).toLowerCase()!==folder.toLowerCase())throw Error()
     let st
     try{st=fs.lstatSync(file)}catch(e){if(e.code==='ENOENT')return {enabled:false};throw e}
     if(st.isFile()&&st.nlink===1&&st.size<65536){
       const link=shell.readShortcutLink(file)
       if(link.target.toLowerCase()===exe.toLowerCase()&&link.args===spec.args&&link.description===description)return {enabled:true}
     }
   }catch{}
   return {enabled:false,blocked:true}
 }
 function toggle(value){
   const current=state()
   if(value===undefined)return current
   if(typeof value!=='boolean'||changing||current.blocked)throw Error('请检查发送到目录中的同名入口')
   if(current.enabled===value)return current
   changing=true
   return (async()=>{
     try{
       if(value)await temp.using('accept',async({dir})=>{
         const staged=path.join(dir,name)
         if(!shell.writeShortcutLink(staged,'create',spec))throw Error('创建入口失败')
         fs.copyFileSync(staged,file,fs.constants.COPYFILE_EXCL)
       })
       else{
         if(!state().enabled)throw Error('入口已更改')
         await shell.trashItem(file)
       }
       const next=state()
       if(next.blocked||next.enabled!==value)throw Error('请在发送到目录检查快捷方式')
       return next
     }finally{changing=false}
   })()
 }
 const queue=[]
 function enqueue(files){
   if(!Array.isArray(files)||!files.length||!state().enabled)return false
   const paths=parse([marker,...files])
   if(!paths.length||queue.length>=8)return false
   queue.push(paths)
   return true
 }
 function take(){
   if(!state().enabled){queue.length=0;return []}
   return (queue.shift()||[]).filter(file=>{
     try{
       const s=fs.lstatSync(file)
       return s.isFile()&&!s.isSymbolicLink()&&fs.realpathSync.native(file).toLowerCase()===file.toLowerCase()
     }catch{return false}
   })
 }
 return {toggle,enqueue,take,pending:()=>queue.length>0}
}
module.exports={integration,parse,name}
