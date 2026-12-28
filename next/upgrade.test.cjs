const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const inspect=require('./desktop/upgrade.cjs')
function fixture(){
 const home=fs.realpathSync.native(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pane-upgrade-')))
 function dir(name){
   const root=path.join(home,name,'PaneData')
   fs.mkdirSync(root,{recursive:true})
   return root
 }
 function db(root,sql,file='applications.db'){
   const store=new DatabaseSync(path.join(root,file))
   try{store.exec(sql)}finally{store.close()}
 }
 const current=dir('current'),old=dir('old'),legacy=dir('legacy'),empty=dir('empty')
 const schema='CREATE TABLE apps(id INTEGER PRIMARY KEY,source TEXT,name TEXT,favorite INTEGER,sortKey INTEGER); CREATE TABLE collections(id INTEGER PRIMARY KEY,name TEXT); CREATE TABLE membership(g INTEGER,a INTEGER);'
 db(current,schema+"INSERT INTO apps VALUES(1,'c:/private/tool.exe','Editor',0,3); INSERT INTO collections VALUES(1,'Work')")
 db(old,schema+"INSERT INTO apps VALUES(3,'C:/private/tool.exe','Tool',1,2),(4,'d:/private/editor.exe','editor',0,1); INSERT INTO collections VALUES(5,'work'); INSERT INTO membership VALUES(5,3),(5,33)")
 db(legacy,"CREATE TABLE apps(id INTEGER PRIMARY KEY,source TEXT,name TEXT); INSERT INTO apps VALUES(1,'old','one'),(2,'OLD','two')")
 for(const root of [current,old]){
   const folder=path.join(root,'p2-shelf')
   fs.mkdirSync(folder)
   db(folder,"CREATE TABLE items(path TEXT,state TEXT); INSERT INTO items VALUES('C:/private/file','ready'); CREATE TABLE pins(path TEXT); INSERT INTO pins VALUES('C:/private')"+(root===old?"; INSERT INTO items VALUES('C:/private/pending','sending')":''),'shelf.db')
 }
 return {home,current,old,legacy,empty,dir,db,close:()=>fs.rmSync(home,{recursive:true,force:true})}
}
async function test(){
 const {home,current,old,legacy,empty,dir,db,close}=fixture()
 const snapshot=()=>fs.readdirSync(home,{recursive:true}).sort().map(name=>{
   const file=path.join(home,name)
   return [name,fs.statSync(file).isFile()?fs.readFileSync(file):null]
 })
 try{
   const before=snapshot()
   const result=await inspect(old,current)
   assert.deepEqual(result.apps,{total:2,current:1,duplicate:1,sameName:1,legacy:false,sorted:2,favorites:1})
   assert.equal(result.groups.duplicate,1)
   assert.equal(result.groups.orphans,1)
   assert.equal(result.shelf.duplicate,1)
   assert.equal(result.shelf.review,1)
   assert.equal(result.pins.duplicate,1)
   assert(!JSON.stringify(result).includes('private'))
   assert.deepEqual(await inspect(old,current),result)
   const partial=await inspect(legacy,current)
   assert(partial.apps.legacy&&partial.apps.duplicate===1&&!partial.shelf)
   assert.deepEqual(snapshot(),before)
   console.log('PASS read-only PaneData comparison, conflicts, sorting, partial legacy schema and byte-identical repeat')
   const bad=dir('bad'),view=dir('view'),journal=dir('journal')
   fs.writeFileSync(path.join(bad,'applications.db'),'bad')
   db(view,'CREATE VIEW apps AS SELECT 1 AS id,2 AS name,3 AS source')
   db(journal,'CREATE TABLE apps(id,name,source)')
   fs.writeFileSync(path.join(journal,'applications.db-wal'),'busy')
   const invalid=snapshot()
   for(const root of [empty,current,bad,view,journal])await assert.rejects(inspect(root,current),/无法检查/)
   assert.deepEqual(snapshot(),invalid)
   if(process.platform!=='win32'){
     const link=dir('link')
     fs.symlinkSync(path.join(old,'applications.db'),path.join(link,'applications.db'))
     await assert.rejects(inspect(link,current),/无法检查/)
   }
   console.log('PASS refuse empty, current, corrupt, view and live sidecar databases without writing')
 }finally{close()}
}
module.exports=fixture
if(require.main===module)test().catch(e=>{console.error(e);process.exitCode=1})
