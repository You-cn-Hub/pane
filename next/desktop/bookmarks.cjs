'use strict'
function webAddress(value){
 if(typeof value!=='string'||value.length>2048||!/^https?:\/\//i.test(value)||/[\s\\<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value))throw Error('请输入一条 HTTP 或 HTTPS 网址')
 let url
 try{url=new URL(value)}catch{throw Error('网址无效')}
 if(url.username||url.password||url.href.length>2048)throw Error('网址过长或带有登录信息')
 return url.href
}
function library(db){
 db.exec('CREATE TABLE IF NOT EXISTS bookmarks(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,url TEXT UNIQUE NOT NULL)')
 const list=()=>db.prepare('SELECT id,title,url FROM bookmarks ORDER BY id DESC LIMIT 500').all()
 const add=({title,url})=>{
   url=webAddress(url)
   if(typeof title!=='string'||title.length>100||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(title))throw Error('标题无效')
   title=title.trim()||new URL(url).hostname
   if(list().length>=500)throw Error('已达到 500 条上限')
   if(!db.prepare('INSERT INTO bookmarks(title,url) VALUES(?,?) ON CONFLICT(url) DO NOTHING').run(title,url).changes)throw Error('已收藏这个网址')
 }
 const get=id=>{
   const row=Number.isSafeInteger(id)&&db.prepare('SELECT id,title,url FROM bookmarks WHERE id=?').get(id)
   if(!row)throw Error('收藏已变化，请刷新')
   return row
 }
 const remove=row=>{
   if(!db.prepare('DELETE FROM bookmarks WHERE id=? AND url=? AND title=?').run(row.id,row.url,row.title).changes)throw Error('收藏已变化，请刷新')
 }
 async function open(id,confirm,launch){
   const row=get(id),url=webAddress(row.url)
   if(!await confirm(url))return false
   if(get(id).url!==row.url)throw Error('网址已变化，请重新确认')
   await launch(url)
   return true
 }
 return {list,add,get,remove,open}
}
module.exports={library,webAddress}
