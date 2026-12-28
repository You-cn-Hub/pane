'use strict'
;(()=>{
 const open=()=>{if(!busy&&!document.querySelector('dialog[open]'))api.openControl()}
 $('settings').onclick=open
 document.addEventListener('keydown',e=>{
   if(!e.ctrlKey||e.isComposing||document.querySelector('dialog[open]'))return
   if(e.key.toLowerCase()==='k'){e.preventDefault();open()}
   if(e.key.toLowerCase()==='f'&&!document.querySelector('main').hidden){
     e.preventDefault();$('search').focus();$('search').select()
   }
 })
 function snapshot(){
   return {mode:classic?'classic':'glass',delay,dock:window.dockPreferences(true),backup:!!state.hasBackup,
     apps:state.apps?.length||0,files:state.rows.length,shortcut:$('help').textContent}
 }
 api.controlJob(async(id,op,v)=>{
   try{
     if(busy)throw Error('Pane 正在处理任务，请稍后重试')
     if(['save','import','undo'].includes(op)&&window.hasDockDraft()){
       api.controlReply(id,{error:'请先保存或取消 Dock 外观预览',code:'DOCK_DRAFT'})
       return
     }
     let result
     if(op==='go'){
       if(document.querySelector('dialog[open]'))throw Error('请先关闭 Pane 中的对话框')
       if(v==='add'||v==='file'){$(v==='add'?'apps':'files').click();$('pick').click()}
       else{
         if(['newGroup','desktop','folder','auditApps','systemEntries','storeEntries'].includes(v))$('apps').click()
         if(v==='pin')$('files').click()
         $(v).click()
       }
       result={}
     }else if(op==='export'){
       const cfg={schemaVersion:1,mode:classic?'classic':'glass',delay,dock:window.dockPreferences(true)}
       if(v)cfg.pins=state.pins
       result={saved:await api.export(JSON.stringify(cfg))}
     }else if(op==='preview')result=await api.preview(v)
     else{
       if(op!=='read'){
         const current=window.dockPreferences(true)
         const raw=op==='save'?JSON.stringify({schemaVersion:1,mode:v.mode,delay:v.delay,dock:v.dock}):v
         let error
         await run(async()=>{
           try{return await (op==='undo'?api.restore(current):api.apply(raw,current))}
           catch(e){error=e;throw e}
         })
         if(error)throw error
       }
       result=snapshot()
     }
     api.controlReply(id,result)
   }catch(e){api.controlReply(id,{error:e.message.split('Error: ').pop()})}
 })
})()
