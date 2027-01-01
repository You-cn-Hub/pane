'use strict'
const keys=[
 ['primary','CommandOrControl+Shift+Space','Ctrl + Shift + 空格'],
 ['alternate','Alt+Shift+Space','Alt + Shift + 空格'],
 ['letter','Control+Alt+P','Ctrl + Alt + P']
]
function storage(db){
 return {
   shake(enabled){
     if(enabled===undefined&&!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='file_shake'").get())return false
     db.exec('CREATE TABLE IF NOT EXISTS file_shake(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER)')
     if(typeof enabled==='boolean')db.prepare('INSERT OR REPLACE INTO file_shake VALUES(1,?)').run(Number(enabled))
     return db.prepare('SELECT enabled FROM file_shake WHERE id=1').get()?.enabled===1
   },
   picker(enabled){
     db.exec('CREATE TABLE IF NOT EXISTS file_shortcut(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER)')
     if(typeof enabled==='boolean')db.prepare('INSERT OR REPLACE INTO file_shortcut VALUES(1,?)').run(Number(enabled))
     return db.prepare('SELECT enabled FROM file_shortcut WHERE id=1').get()?.enabled===1
   },
   load(){
     if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='pane_hotkey'").get())return 'auto'
     return db.prepare('SELECT choice FROM pane_hotkey WHERE id=1').get()?.choice
   },
   save(choice){
     db.exec('CREATE TABLE IF NOT EXISTS pane_hotkey(id INTEGER PRIMARY KEY CHECK(id=1),choice TEXT NOT NULL)')
     db.prepare('INSERT OR REPLACE INTO pane_hotkey(id,choice) VALUES(1,?)').run(choice)
   }
 }
}
function bind(registry,store,reveal,disabled=false){
 let active,choice='auto'
 const valid=id=>id==='auto'||id==='off'||keys.some(k=>k[0]===id)
 const read=()=>({choice,active:active?.[2]||false})
 function change(id,startup=false){
   if(!valid(id))throw Error('请选择列表中的快捷键')
   if(disabled)return read()
   let next
   for(const item of keys){
     if(id!=='auto'&&id!==item[0])continue
     if(item===active){next=item;break}
     try{if(registry.register(item[1],reveal)){next=item;break}}catch{}
   }
   if(!startup){
     if(!next&&id!=='off')throw Error('快捷键已占用或不可用，原设置未更改。')
     try{store.save(id)}catch{
       if(next&&next!==active)registry.unregister(next[1])
       throw Error('快捷键未保存，请检查应用库权限。')
     }
   }
   if(active&&active!==next)registry.unregister(active[1])
   choice=id;active=next
   return read()
 }
 let initial
 try{initial=store.load()}catch{}
 change(valid(initial)?initial:'auto',true)
 return {read,apply:id=>change(id)}
}
function bindPicker(registry,store,pick,disabled=false){
 const key='Control+Alt+Shift+F'
 let enabled=store.picker(),active=false
 const register=()=>{try{return !disabled&&registry.register(key,pick)}catch{return false}}
 if(enabled)active=register()
 return value=>{
   if(value===undefined)return {enabled,active}
   if(typeof value!=='boolean'||disabled)throw Error('快捷键不可用')
   const added=value&&!active
   if(added&&!register())throw Error('文件快捷键已占用或不可用，设置未更改')
   try{store.picker(value)}catch{
     if(added)registry.unregister(key)
     throw Error('快捷键未保存，原设置保留')
   }
   if(active&&!value)registry.unregister(key)
   enabled=active=value
   return {enabled,active}
 }
}
module.exports={storage,bind,bindPicker}
