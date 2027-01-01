'use strict'
const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
function allowed(file){
 if(!path.isAbsolute(file)||path.extname(file).toLowerCase()!=='.md'||file.startsWith('\\\\')||
    file.slice(2).includes(':')||file.split(/[\\/]/).some(part=>/^([.]|AGENTS\.md$|10-原始源$|90-归档$|00-摩羯$|附件$|ChatHistory$|wiki$)/i.test(part)))return false
 return true
}
function inspect(file){
 if(!allowed(file))throw Error('请选择可编辑的本地 Markdown 笔记')
 const stat=fs.lstatSync(file,{bigint:true})
 if(!stat.isFile()||stat.nlink!==1n||stat.size>8388608n||fs.realpathSync.native(file)!==file)throw Error('需要普通文件，最大 8 MB，不能通过链接写入')
 return stat
}
const same=(a,b)=>['dev','ino','mtimeNs','ctimeNs','size','nlink'].every(k=>a[k]===b[k])
const changed=()=>Error('笔记已变动，请重新检查')
function snapshot(file,stat){
 const fd=fs.openSync(file,'r')
 try{
   const verify=()=>{if(!same(stat,fs.fstatSync(fd,{bigint:true}))||!same(stat,inspect(file)))throw changed()}
   verify()
   const bytes=Buffer.alloc(Number(stat.size))
   let offset=0
   while(offset<bytes.length){
     const n=fs.readSync(fd,bytes,offset,bytes.length-offset,offset)
     if(!n)throw changed()
     offset+=n
   }
   verify()
   return bytes
 }finally{fs.closeSync(fd)}
}
async function capture(file,text,confirm,expected){
 if(typeof text!=='string'||text.length>4000||!text.trim()||text.includes('\x00'))throw Error('请输入 1 至 4000 字')
 const stat=inspect(file)
 if(expected&&!same(stat,expected))throw changed()
 if(!text.isWellFormed())throw Error('文字含不完整字符，请重新输入')
 const before=snapshot(file,stat)
 if(before.includes(0)||!require('node:buffer').isUtf8(before))throw Error('只支持 UTF-8 文本')
 const nl=before.includes('\r\n')?'\r\n':'\n'
 const append=Buffer.from((before.length?(before.at(-1)===10?nl:nl+nl):'')+text.replace(/\r\n?/g,'\n').replace(/\n/g,nl)+nl)
 const tail=Buffer.from(text.replace(/\r\n?/g,'\n').replace(/\n/g,nl)+nl)
 if(before.equals(tail)||(before.length>tail.length&&before.at(-tail.length-1)===10&&before.subarray(-tail.length).equals(tail)))throw Error('笔记末尾已有相同内容，未重复写入')
 const backup=file+'.pane-'+randomUUID()+'.bak'
 const after=before.length+append.length
 if(after>8388608)throw Error('追加后会超过 8 MiB，请另选笔记')
 const preview=[file,'原文 '+before.length+' 字节，新增 '+append.length+' 字节，写入后 '+after+' 字节',
   'UTF-8 · '+(nl.length===2?'CRLF':'LF')+' · 同目录原文备份 '+path.basename(backup),
   '以下仅为实际新增内容（含换行）',append.toString('utf8')].join('\n')
 if(await confirm(file,text,path.basename(backup),preview)!==true)return {canceled:true}
 if(!same(stat,inspect(file)))throw changed()
 const fd=fs.openSync(file,fs.constants.O_RDWR|fs.constants.O_APPEND)
 try{
   const check=()=>{if(!same(stat,fs.fstatSync(fd,{bigint:true}))||!same(stat,inspect(file))||!snapshot(file,stat).equals(before))throw changed()}
   check()
   fs.writeFileSync(backup,before,{flag:'wx',flush:true,mode:0o600})
   if(!fs.readFileSync(backup).equals(before))throw Error('备份校验失败')
   check()
   try{
     if(fs.writeSync(fd,append)!==append.length)throw Error()
     fs.fsyncSync(fd)
     if(!fs.readFileSync(file).equals(Buffer.concat([before,append])))throw Error()
   }catch{throw Error('未能确认写入结果，请先核对笔记和同目录备份，避免重复追加')}
 }finally{fs.closeSync(fd)}
 return {name:path.basename(file),backup:path.basename(backup)}
}
module.exports=capture
capture.allowed=allowed
