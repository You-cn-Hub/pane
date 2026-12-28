const path=require('node:path')
function valid(file){
 return typeof file==='string'&&/^[a-z]:[\\/]/i.test(file)&&path.win32.basename(file).toLowerCase()==='codex.exe'
}
// Only the native picker can supply an executable. Nothing persists between sessions.
function session(pick,adapter=require('./codex.cjs')){
 let file=null,active=null
 return async action=>{
   if(action==='disconnect'||action==='cancel'){
     active?.abort()
     if(action==='disconnect')file=null
     return {status:file?'cancelled':'offline',connected:!!file}
   }
   if(!['connect','refresh'].includes(action))return {status:'offline',connected:false}
   if(active)return {status:'busy',connected:!!file}
   const request=new AbortController()
   active=request
   try{
     if(action==='connect'){
       file=null
       const selected=await pick()
       if(request.signal.aborted||!selected)return {status:'offline',connected:false}
       if(!valid(selected))return {status:'invalid',connected:false}
       file=selected
     }
     if(!file)return {status:'offline',connected:false}
     const result=await adapter.read(file,request.signal)
     if(request.signal.aborted)return {status:'cancelled',connected:!!file}
     if(result.status==='missing')file=null
     return {...result,connected:!!file}
   }catch{return {status:'failed',connected:!!file}}
   finally{active=null}
 }
}
module.exports={session,valid}
