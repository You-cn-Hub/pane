'use strict'
if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const inspect=require('./desktop/upgrade.cjs'),fixture=require('./upgrade.test.cjs')
async function test(){
 const {Shelf}=await import('./shelf.mjs')
 const {home,dir,close}=fixture(),old=dir('from'),current=dir('to')
 const root=d=>path.join(d,'p2-shelf')
 const source=new Shelf(root(old)),target=new Shelf(root(current))
 const bytes=d=>fs.readFileSync(path.join(root(d),'shelf.db'))
 const file=name=>{
   const f=path.join(home,name)
   fs.writeFileSync(f,'fixture '+name)
   return f
 }
 const folder=name=>{
   const f=path.join(home,name)
   fs.mkdirSync(f)
   return f
 }
 try{
   const existing=file('existing'),first=file('first'),second=file('second'),untouched=file('unselected')
   const gone=file('gone'),changed=file('changed'),sent=file('sent'),swapped=file('swapped')
   const local=folder('pinned'),pin=folder('work'),missing=folder('missing'),replaced=folder('replaced')
   for(const f of [existing,first,second,untouched,gone,changed,sent,swapped])source.add(f)
   for(const p of [local,pin,missing,replaced])source.pin(p)
   source.db.prepare("UPDATE items SET state='done' WHERE path=?").run(sent)
   source.db.prepare("INSERT INTO items(path,state,stamp,bytes) VALUES(?,'ready','fake',1)").run('../unsafe')
   target.add(existing)
   target.pin(local)
   const apply=(p,ids)=>inspect.importShelf(old,current,p.refs.revision,ids)
   const ids=(p,paths)=>paths.map(f=>p.refs.entries.find(r=>r.path===f).id)
   const preview=await inspect(old,current)
   assert.equal(preview.refs.conflict,2)
   assert.equal(preview.refs.invalid,2)
   assert.equal(preview.refs.entries.length,9)
   const selection=ids(preview,[first,second,pin])
   await assert.rejects(apply(preview,[selection[0],selection[0]]),/未导入/)
   await assert.rejects(apply(preview,[10000]),/未导入/)
   source.db.exec("UPDATE items SET reason='new' WHERE id=1")
   await assert.rejects(apply(preview,selection),/未导入/)
   const before=await inspect(old,current),original=bytes(old)
   target.db.exec('CREATE UNIQUE INDEX fail_second ON items(state) WHERE id>1')
   await assert.rejects(apply(before,selection),/未导入/)
   const blocked=await inspect(old,current),base=bytes(current)
   await assert.rejects(apply(blocked,selection),/未导入/)
   assert.deepEqual(bytes(current),base)
   target.db.exec('DROP INDEX fail_second')
   const ready=await inspect(old,current),prior=bytes(current)
   fs.unlinkSync(gone)
   fs.appendFileSync(changed,'-modified')
   fs.rmdirSync(missing)
   fs.renameSync(replaced,replaced+'-original')
   fs.mkdirSync(replaced)
   fs.renameSync(swapped,swapped+'-original')
   if(process.platform!=='win32')fs.symlinkSync(untouched,swapped)
   else fs.mkdirSync(swapped)
   const bad=[gone,changed,missing,replaced,swapped]
   const skip=await apply(ready,ids(ready,bad))
   assert.equal(skip.skipped.length,5)
   assert(!skip.backup)
   assert.deepEqual(bytes(current),prior)
   const result=await apply(ready,ids(ready,[pin,second,first,...bad]))
   assert.equal(result.files,2)
   assert.equal(result.pins,1)
   assert.equal(result.skipped.length,5)
   assert.deepEqual(fs.readFileSync(path.join(current,result.backup)),prior)
   assert.deepEqual(target.list().map(r=>r.path),[existing,first,second])
   assert(target.list().every(r=>r.availability==='可用'))
   assert.deepEqual(target.pins().map(r=>r.path),[local,pin])
   const renderer=fs.readFileSync('./desktop/renderer.js','utf8')
   const refreshed={pins:[local,pin],rows:[],added:[],results:[],errors:[]}
   const context={floatKey:'',api:{list:async()=>refreshed},state:{pins:[local]},target:local,busy:false,applications:true,
     selected:new Set(),summary(){},note(){},paint(){},importGroup(){},pruneIcons(){},section(){throw Error('unexpected section change')},
     localStorage:{setItem(k,v){context.saved=v}}}
   const run=require('node:vm').runInNewContext(renderer.slice(renderer.indexOf('async function run(fn,'),renderer.indexOf('function describeDockDrop'))+';run',context)
   await run(context.api.list)
   assert.equal(context.target,local)
   assert.equal(context.saved,local)
   assert.equal(context.state,refreshed)
   context.floatKey='files';context.target=pin
   await run(context.api.list)
   assert.equal(context.target,pin)
   assert.equal(context.saved,local)
   context.floatKey=''
   context.writable=r=>r.state==='ready'
   context.selected.add(9)
   context.api.list=async()=>({...refreshed,disabled:[pin],rows:[{id:9,state:'ready'}]})
   context.note=value=>{context.message=value}
   const fail=async()=>{throw Error('stale destination')}
   await run(fail,true)
   assert.equal(context.target,'')
   assert.equal(context.saved,'')
   assert.equal(context.message,'stale destination')
   assert(context.selected.has(9))
   assert.deepEqual(context.state.disabled,[pin])
   context.target=local
   context.api.list=fail
   await run(fail,true)
   assert.equal(context.target,'')
   assert.match(context.message,/无法刷新/)
   console.log('PASS failed delivery invalidates stale target without fallback, retains ready selection and error')
   assert.deepEqual(fs.readdirSync(pin),[])
   assert.equal(fs.readFileSync(first,'utf8'),'fixture first')
   assert.equal(fs.readFileSync(second,'utf8'),'fixture second')
   assert.equal(fs.readFileSync(untouched,'utf8'),'fixture unselected')
   await assert.rejects(apply(ready,selection),/未导入/)
   const again=await inspect(old,current)
   assert.equal(again.refs.conflict,5)
   assert(!again.refs.entries.some(r=>[first,second,pin].includes(r.path)))
   assert.deepEqual(bytes(old),original)
   console.log('PASS selected ready shelf references, pin identity, invalid paths, stale libraries, backup, rollback, order and no file transfer')
 }finally{source.close();target.close();close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
