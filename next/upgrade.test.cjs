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
 const schema='CREATE TABLE apps(id INTEGER PRIMARY KEY,source TEXT,name TEXT,favorite INTEGER DEFAULT 0,sortKey INTEGER); CREATE TABLE collections(id INTEGER PRIMARY KEY,name TEXT); CREATE TABLE membership(g INTEGER,a INTEGER);'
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
   db(old,"INSERT INTO collections VALUES(6,'Studio'),(7,'Music'),(8,'Missing'),(9,'全部'); INSERT INTO membership VALUES(6,3),(7,3),(8,4)")
   const file=root=>path.join(root,'applications.db')
   const bytes=root=>fs.readFileSync(file(root))
   const beforeOld=bytes(old)
   const first=await inspect(old,current)
   assert.deepEqual(first.plan,{names:['Studio','Music'],count:2,links:2,conflict:1,invalid:1,missing:1})
   db(old,"UPDATE apps SET name='Changed' WHERE id=3")
   await assert.rejects(inspect.importGroups(old,current,first.revision),/未导入/)
   const second=await inspect(old,current)
   db(current,"UPDATE apps SET name='Current' WHERE id=1")
   await assert.rejects(inspect.importGroups(old,current,second.revision),/未导入/)
   assert.deepEqual(fs.readdirSync(current).sort(),['applications.db','p2-shelf'])
   assert(!beforeOld.equals(bytes(old)))
   const original=bytes(old)
   db(current,'CREATE UNIQUE INDEX fail_second_group ON membership(a)')
   const blocked=await inspect(old,current)
   const initial=bytes(current)
   await assert.rejects(inspect.importGroups(old,current,blocked.revision),/未导入/)
   assert.deepEqual(bytes(current),initial)
   assert.deepEqual(bytes(old),original)
   db(current,'DROP INDEX fail_second_group')
   const ready=await inspect(old,current),prior=bytes(current)
   const result61=await inspect.importGroups(old,current,ready.revision)
   assert.equal(result61.added,2)
   assert.deepEqual(fs.readFileSync(path.join(current,result61.backup)),prior)
   const verify=new DatabaseSync(file(current),{readOnly:true})
   try{
     assert.deepEqual(verify.prepare('SELECT name FROM collections ORDER BY id').all().map(r=>r.name),['Work','Studio','Music'])
     assert.deepEqual(verify.prepare('SELECT g,a FROM membership ORDER BY g').all().map(r=>[r.g,r.a]),[[2,1],[3,1]])
     assert.equal(verify.prepare('SELECT count(*) AS n FROM apps').get().n,1)
   }finally{verify.close()}
   const done=snapshot()
   await assert.rejects(inspect.importGroups(old,current,ready.revision),/未导入/)
   const repeat=await inspect(old,current)
   assert.equal(repeat.plan.count,0)
   await assert.rejects(inspect.importGroups(old,current,repeat.revision),/未导入/)
   assert.deepEqual(snapshot(),done)
   assert.deepEqual(bytes(old),original)
   console.log('PASS group-only backup, stale source and target, second insert rollback, ID remap and repeat protection')
   const live=dir('live')
   const library=require('./desktop/launcher.cjs').library(live,{})
   try{
     db(live,"INSERT INTO apps(id,source,name) VALUES(71,'C:/private/tool.exe','Local')")
     library.saveGroup(0,'Work',[71])
     const plan=await inspect(old,live)
     const beforeLive=bytes(live)
     const applied=await inspect.importGroups(old,live,plan.revision)
     assert.deepEqual(fs.readFileSync(path.join(live,applied.backup)),beforeLive)
     assert.deepEqual(library.groups().map(g=>[g.name,g.ids]),[['Work',[71]],['Studio',[71]],['Music',[71]]])
     assert.equal(library.list().length,1)
     assert.deepEqual(bytes(old),original)
     console.log('PASS running launcher library sees newly mapped groups without changing existing memberships')
   }finally{library.close()}
   const subset=dir('subset')
   const openSubset=()=>require('./desktop/launcher.cjs').library(subset,{})
   openSubset().close()
   db(subset,"INSERT INTO apps(id,source,name) VALUES(91,'C:/private/tool.exe','Local')")
   const p=await inspect(old,subset),subsetBefore=bytes(subset)
   for(const names of [[],['fake'],['Studio','Studio']]){
     await assert.rejects(inspect.importGroups(old,subset,p.revision,names))
     assert.deepEqual(bytes(subset),subsetBefore)
   }
   const saved=await inspect.importGroups(old,subset,p.revision,['Music'])
   assert.deepEqual(fs.readFileSync(path.join(subset,saved.backup)),subsetBefore)
   const restarted=openSubset()
   try{assert.deepEqual(restarted.groups().map(g=>g.name),['Music'])}finally{restarted.close()}
   assert.deepEqual(bytes(old),original)
   console.log('PASS selected groups survive restart, invalid selections rejected, original and backup intact')
   const ambiguous=dir('ambiguous')
   db(ambiguous,"CREATE TABLE apps(id INTEGER PRIMARY KEY,source TEXT,name TEXT,kind TEXT,favorite INTEGER); INSERT INTO apps VALUES(1,'shell:MyComputerFolder','PC','shell',1),(2,'shell:mycomputerfolder','Other','shell',0)")
   const starTarget=dir('starTarget')
   db(starTarget,"CREATE TABLE apps(id INTEGER PRIMARY KEY,source TEXT,name TEXT,kind TEXT,favorite INTEGER); INSERT INTO apps VALUES(7,'shell:MyComputerFolder','Computer','shell',0)")
   const uncertain=await inspect(ambiguous,starTarget)
   assert.deepEqual(uncertain.favorites,{entries:[],unmatched:1,existing:0})
   await assert.rejects(inspect.importFavorites(ambiguous,starTarget,uncertain.revision,[7]),/未补齐/)
   assert.deepEqual(fs.readdirSync(starTarget),['applications.db'])
   console.log('PASS ambiguous favorite source cannot be selected or forced into the current library')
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
