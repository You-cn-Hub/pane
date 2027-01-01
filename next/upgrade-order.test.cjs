'use strict'
if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {DatabaseSync}=require('node:sqlite')
const {library}=require('./desktop/launcher.cjs')
const inspect=require('./desktop/upgrade.cjs')
const fixture=require('./upgrade.test.cjs')
async function test(){
 const {dir,close}=fixture()
 const source=dir('ordered'),current=dir('mixed'),fresh=dir('fresh')
 const database=root=>path.join(root,'applications.db')
 const bytes=root=>fs.readFileSync(database(root))
 const original=library(source,{}),next=library(fresh,{})
 let live=library(current,{})
 function seed(root,rows){
   const db=new DatabaseSync(database(root))
   try{
     const insert=db.prepare("INSERT INTO apps(id,name,kind,source,favorite,sortKey) VALUES(?,?,'store',?,?,?)")
     for(const [id,name,star,key,app=id] of rows)
       insert.run(id,name,'shell:AppsFolder\\Example.Test_123456789abcd!App'+app,star,key)
   }finally{db.close()}
 }
 try{
   seed(source,[[1,'Zulu',0,null],[2,'Yarrow',0,4],[3,'Bravo',1,null],[4,'Cedar',0,4],
     [5,'Local name',0,-2],[6,'Hotel',1,100],[7,'Aster',0,null],[8,'Other source name',0,0]])
   original.saveGroup(0,'Transferred',[1,2,3,4,6,8])
   seed(current,[[401,'Existing star',1,null],[402,'Local name',0,50],[403,'Zen',0,null],
     [404,'Existing target',0,1,8],[405,'Beta',0,null]])
   const names=lib=>lib.list().map(r=>r.name)
   const pre=names(live),records=live.list().map(r=>({...live.get(r.id)}))
   assert.deepEqual(pre,['Existing star','Existing target','Local name','Beta','Zen'])
   const frozen=bytes(source),initial=bytes(current)
   const preview=await inspect(source,current)
   const entries=preview.appPlan.entries
   assert.deepEqual(entries.map(r=>r.name),['Hotel','Bravo','Cedar','Yarrow','Aster','Zulu'])
   assert.equal(preview.appPlan.conflict,2)
   assert.deepEqual(entries.map(r=>r.id),original.list().filter(r=>![5,8].includes(r.id)).map(r=>r.id))
   const selected=entries.filter(r=>r.id!==7).reverse()
   const saved=await inspect.importApps(source,current,preview.revision,selected)
   assert.deepEqual(fs.readFileSync(path.join(current,saved.backup)),initial)
   const batch=['Hotel','Bravo','Cedar','Yarrow','Zulu']
   assert.deepEqual(names(live),[...pre,...batch])
   for(const prior of records)assert.deepEqual({...live.get(prior.id)},{...prior,importOrder:null})
   await assert.rejects(inspect.importApps(source,current,preview.revision,selected),/未导入/)
   const more=await inspect(source,current)
   assert.deepEqual(more.appPlan.entries.map(r=>r.name),['Aster'])
   await inspect.importApps(source,current,more.revision,more.appPlan.entries)
   live.close()
   live=library(current,{})
   assert.deepEqual(names(live),[...pre,...batch,'Aster'])
   const groups=await inspect(source,current)
   assert.equal(groups.appPlan.entries.length,0)
   await inspect.importGroups(source,current,groups.revision)
   assert.deepEqual(live.groups()[0].ids.map(id=>live.get(id).name),['Existing target',...batch])
   const stars=await inspect(source,current)
   await inspect.importFavorites(source,current,stars.revision,stars.favorites.entries.map(r=>r.id))
   assert.deepEqual(names(live),['Existing star','Hotel','Bravo',...pre.slice(1),'Cedar','Yarrow','Zulu','Aster'])
   assert.deepEqual(bytes(source),frozen)
   const again=await inspect(current,fresh)
   assert.deepEqual(again.appPlan.entries.map(r=>r.name),names(live))
   const before=live.list()
   live.move(before.at(-1).id,before[3].id,false)
   assert.deepEqual(names(live),[...before.slice(0,3),before.at(-1),...before.slice(3,-1)].map(r=>r.name))
   assert.deepEqual((await inspect(current,fresh)).appPlan.entries.map(r=>r.name),names(live))
   console.log('PASS old visible order, tied and null keys, mixed conflicts, append batches, restart, groups, favorites and drag override')
 }finally{original.close();next.close();live.close();close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
