'use strict'
const keys=[
 ['primary','CommandOrControl+Shift+Space','Ctrl + Shift + 空格'],
 ['alternate','Alt+Shift+Space','Alt + Shift + 空格'],
 ['letter','Control+Alt+P','Ctrl + Alt + P']
]
function storage(db){
 return {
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
module.exports={storage,bind}
