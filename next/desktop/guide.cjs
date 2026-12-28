const fs=require('node:fs'),path=require('node:path')
const templates=['办公','设计','游戏','娱乐','学习','工具']
function fresh(home){
 // Check before either database is opened. An empty existing library is still an upgrade.
 return !['applications.db','p2-shelf','shelf.db'].some(name=>fs.existsSync(path.join(home,name)))
}
function create(db,isNew){
 db.exec('CREATE TABLE IF NOT EXISTS onboarding(id INTEGER PRIMARY KEY CHECK(id=1),status TEXT NOT NULL)')
 const read=db.prepare('SELECT status FROM onboarding WHERE id=1')
 const write=db.prepare('INSERT OR REPLACE INTO onboarding(id,status) VALUES(1,?)')
 const welcome=isNew&&!read.get()&&!db.prepare('SELECT 1 FROM apps UNION ALL SELECT 1 FROM collections LIMIT 1').get()
 // If the process exits mid-tour, leave the next launch unobstructed.
 if(welcome)write.run('closed')
 const insert=db.prepare('INSERT INTO collections(name) VALUES(?) ON CONFLICT(name) DO NOTHING')
 function finish(status,names){
   if(!['completed','skipped','closed'].includes(status)||!Array.isArray(names)||
      names.length>templates.length||names.some(n=>!templates.includes(n))||
      (status!=='completed'&&names.length))throw Error('导览选择无效')
   db.exec('BEGIN IMMEDIATE')
   try{
     let added=0
     for(const name of new Set(names))added+=insert.run(name).changes
     write.run(status)
     db.exec('COMMIT')
     return added
   }catch(e){db.exec('ROLLBACK');throw e}
 }
 return {welcome,templates,finish,status:()=>read.get()?.status}
}
module.exports={fresh,create}
