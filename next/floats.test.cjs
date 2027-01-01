'use strict'
if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {DatabaseSync}=require('node:sqlite')
const {valid,request,storage,anchor,place,create}=require('./desktop/floats.cjs')
const left={id:2,workArea:{x:-1280,y:-240,width:1280,height:920}}
const right={id:1,workArea:{x:0,y:0,width:1920,height:1040}}
let displays=[left,right],cursor={x:1910,y:60}
const screen={getCursorScreenPoint:()=>cursor,getPrimaryDisplay:()=>right,getAllDisplays:()=>displays,
 getDisplayNearestPoint:p=>p.x<0?left:right}
const groups=Array.from({length:8},(_,i)=>({id:i+1}))
for(const key of ['apps','inbox','files','apps:3'])assert(valid(key,groups))
for(const key of [undefined,1,'apps:01','apps:-1','apps:0','apps:9','apps:1#x','files:a','apps:9007199254740992','__proto__'])
 assert(!valid(key,groups))
for(const key of ['apps','files','inbox','apps:1']){
 for(const op of ['apply','preview','export','restore','quitPane','saveGroup','dropGroup','agent','bind','control-action','constructor'])
   assert.throws(()=>request(key,{op}),/主窗/)
 assert.deepEqual(request(key,{op:'list',mode:'classic'}),{op:'list'})
}
assert.throws(()=>request('apps',{op:'drop',paths:['file.txt']}),/程序/)
assert.throws(()=>request('files',{op:'launchApp'}),/主窗/)
assert.throws(()=>request('inbox',{op:'pick'}),/主窗/)
assert.throws(()=>request('apps:1',{op:'captureNote'}),/主窗/)
assert.equal(request('files',{op:'pick',appDrop:true}).appDrop,false)
assert.equal(request('files',{op:'captureNote'}).op,'captureNote')
assert.equal(request('apps:1',{op:'pick'}).appsOnly,true)
assert.equal(request('apps:1',{op:'drop',groupId:2,paths:['C:\\a.EXE']}).groupId,1)
assert.equal(request('apps:1',{op:'commitScan',groupId:2}).groupId,1)
console.log('PASS window key validation, scoped operations, file references and forced group target')

const first=place('files',left.workArea,null,{x:-1300,y:900},[])
assert.deepEqual(first,{x:-1280,y:144,width:368,height:536})
assert.deepEqual(place('files',left.workArea,anchor(left,first)),first)
assert.deepEqual(place('files',{x:30,y:50,width:300,height:400},null,cursor,[]),{x:30,y:50,width:300,height:400})
const a=place('apps',right.workArea,null,null,[])
const b=place('files',right.workArea,null,null,[a])
assert(Math.abs(a.x-b.x)>=a.width||Math.abs(a.y-b.y)>=a.height)
console.log('PASS negative monitor, clamping, relative anchor and non-overlapping initial placements')

const db=new DatabaseSync(':memory:'),database=storage(db)
assert.deepEqual(database.load(),[])
database.save([{key:'apps:1',open:true,x:1,y:0,display:1}])
assert.equal(storage(db).load()[0].key,'apps:1')
db.exec("UPDATE float_layout SET settings='{'")
assert.deepEqual(database.load(),[])
database.close()
console.log('PASS SQLite persistence and malformed layout fallback')

class Surface extends EventEmitter{
 constructor(bounds){
   super()
   this.bounds=bounds
   this.webContents={mainFrame:{}}
 }
 getBounds(){return this.bounds}
 setBounds(b){this.bounds=b}
 isMinimized(){return false}
 show(){this.visible=true}
 showInactive(){this.visible=true;this.inactive=true}
 focus(){this.focused=true}
 isDestroyed(){return !!this.dead}
 destroy(){this.dead=true;this.emit('closed')}
}
async function run(){
 let made=0,failed,notices=[],rows=[{key:'apps:88',display:1,x:0,y:1,open:true},{key:'apps',display:2,x:NaN,y:1,open:true}]
 const owner=new Surface({x:1552,y:0,width:368,height:696})
 const make=()=>create({screen,owner,groups:()=>groups,make:b=>{made++;return new Surface(b)},
   load:async(w,key)=>{if(key===failed)throw Error('load failure');w.key=key},
   store:{load:()=>rows,save:data=>rows=data,close(){}},notify:keys=>notices.push(keys),
   canClose:w=>!w.editing,onError:assert.fail})
 let mgr=make()
 await mgr.restore()
 assert.equal(made,0)
 await Promise.all([mgr.action('open','apps:1'),mgr.action('open','apps:1')])
 assert.equal(made,1)
 const group=mgr.entries()[0],w=group.window
 assert(w.focused)
 assert.equal(mgr.source({sender:w.webContents,senderFrame:w.webContents.mainFrame}),group)
 assert(!mgr.source({sender:w.webContents,senderFrame:{}}))
 assert(!mgr.source({sender:{},senderFrame:w.webContents.mainFrame}))
 await assert.rejects(mgr.action('open','files',false,group),/主窗/)
 await assert.rejects(mgr.action('merge',null,false,group),/主窗/)
 await assert.rejects(mgr.action('open','apps:99'),/不存在/)
 failed='files'
 const loading=mgr.action('open','files')
 assert(rows.some(r=>r.key==='files'&&r.open))
 await assert.rejects(loading,/load failure/)
 assert(!rows.some(r=>r.key==='files'&&r.open))
 assert.deepEqual(mgr.keys(),['apps:1'])
 failed=null
 await mgr.action('open','files',true)
 const file=mgr.entries()[1],old=file.window.getBounds()
 assert.equal(old.x,1552)
 mgr.move(file,'start')
 cursor={x:-600,y:184}
 mgr.move(file,'move')
 assert(file.window.getBounds().x<0)
 mgr.move(file,'cancel')
 assert.deepEqual(file.window.getBounds(),old)
 cursor={x:old.x+8,y:old.y+22}
 mgr.move(file,'start')
 cursor={x:-600,y:184}
 mgr.move(file,'end')
 const moved=file.window.getBounds()
 assert.deepEqual([moved.x,moved.y],[-608,144])
 displays=[right]
 mgr.reflow()
 assert(file.window.getBounds().x>=0)
 displays=[left,right]
 mgr.reflow()
 assert.deepEqual(file.window.getBounds(),moved)
 w.editing=true
 await assert.rejects(mgr.action('merge'),/完成/)
 await assert.rejects(mgr.checkGroup(1),/完成/)
 assert.deepEqual(mgr.keys(),['apps:1','files'])
 w.editing=false
 await mgr.checkGroup(1)
 mgr.prune([])
 assert(w.isDestroyed())
 assert.deepEqual(notices.at(-1),['files'])
 await mgr.action('open','inbox')
 await mgr.action('close','inbox')
 mgr.stop()
 file.window.destroy()
 mgr=make()
 await mgr.restore()
 assert.deepEqual(mgr.keys(),['files'])
 assert.deepEqual(mgr.entries()[0].window.getBounds(),moved)
 assert(mgr.entries()[0].window.inactive)
 await mgr.action('close','files',false,mgr.entries()[0])
 await mgr.action('open','files')
 assert.deepEqual(mgr.entries()[0].window.getBounds(),moved)
 for(let i=1;i<=7;i++)await mgr.action('open','apps:'+i)
 await assert.rejects(mgr.action('open','apps'),/最多/)
 assert.deepEqual(await mgr.action('merge'),[])
 assert(!rows.some(r=>r.open))
 mgr.stop()
 console.log('PASS duplicate open, frame ownership, load recovery, drag/cancel, display changes, draft guard, group deletion, restore and merge')
}
run().catch(err=>{console.error(err);process.exitCode=1})

// Exercise the actual IPC dispatcher with a second window loading from lastState.
;(()=>{
 const source=require('node:fs').readFileSync('desktop/main.cjs','utf8')
 const script=source.slice(source.indexOf('   let lastState,promptOwner'),source.indexOf('   const shake=observeScreen()'))
 const published=[]
 let invoke,result
 const child={key:'files',loading:false}
 const context={ipcMain:{handle:(key,fn)=>{assert.equal(key,'pane');invoke=fn}},
   quitting:false,fromBar:()=>false,floats:{source:()=>child,prune:()=>{}},
   windows:{request},apps:{list:()=>[],groups:()=>[],guide:{}},handle:async()=>result,
   both:(name,data)=>published.push([name,data])}
 require('node:vm').runInNewContext(script,context)
 return (async()=>{
   const shelf=[{path:'reference',id:1,batch:'selected',keepBoth:true}]
   result={rows:shelf,pins:[],disabled:[],groups:[],apps:[]}
   await invoke({},{op:'list'})
   for(const op of ['pickVault','refreshVault']){
     result={rows:[{name:'private.md',id:'secret'}],label:'private'}
     assert.equal((await invoke({},{op})).rows[0].name,'private.md')
   }
   result={reviewed:true}
   await invoke({},{op:'verifyPair',ids:[1],token:'old'})
   assert(shelf[0].keepBoth)
   await invoke({},{op:'verifyPair',ids:[1],token:'selected'})
   child.loading=true
   assert.equal((await invoke({},{op:'list'})).rows[0].keepBoth,undefined)
   assert.equal((await invoke({},{op:'list'})).rows,shelf)
   assert.equal(published.length,1)
   assert.equal(published[0][1].rows,shelf)
   console.log('PASS vault picker and refresh stay private and preserve peer shelf hydration')
 })()
})()
