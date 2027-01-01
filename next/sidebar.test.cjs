if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const side=require('./desktop/sidebar.cjs'),position=require('./desktop/position.cjs')
const a={id:1,scaleFactor:1,workArea:{x:0,y:38,width:1920,height:1042}}
const b={id:2,scaleFactor:1.5,workArea:{x:-1230,y:-250,width:1230,height:820}}
const legacy=side.normalize()
assert.deepEqual([32,40,48].map(side.lineLength),[72,88,104])
console.log('PASS vertical wake line lengths and persisted size keys')
assert.deepEqual(position(a.workArea,true),{x:1888,y:509,width:32,height:100})
assert.equal(legacy.auto,false)
assert.equal(legacy.snap,true)
assert.deepEqual(side.normalize({size:400,x:'bogus',auto:'true',side:'bad'}),legacy)
const folded=position(a.workArea,true)
assert(side.inside({x:1919,y:540},folded,true,legacy))
assert(!side.inside({x:1890,y:540},folded,true,legacy))
assert.deepEqual(['left','free','right'].map(s=>side.strip(32,100,s).x),[0,8,16])
const offset={x:12,y:12}
const move=(x,y,s=legacy)=>side.move(b,{x,y},offset,true,s)
const left=move(-1200,-60),right=move(-38,-60),free=move(-800,200)
assert.equal(left.side,'left')
assert.equal(right.side,'right')
assert.equal(move(-39,-60).side,'free')
assert.equal(free.side,'free')
assert.equal(move(-1199,0).side,'free')
assert.equal(side.bounds(b.workArea,true,left).x,-1230)
assert.equal(side.bounds(b.workArea,false,right).x,-368)
assert.deepEqual(side.bounds(b.workArea,true,free),{x:-812,y:188,width:32,height:100})
assert.equal(side.monitor(free,[a,b],a),b)
assert.equal(side.monitor(free,[a],a),a)
assert.equal(side.monitor(free,[a,b],a),b)
console.log('PASS compact defaults, negative coordinates, DIP snap threshold, taskbar and display reconnect')
for(const size of [32,40,48]){
 const settings=side.configure(left,{size,snap:false,auto:true})
 assert.equal(move(-1210,0,settings).side,'free')
 assert.equal(side.configure(settings,{size,snap:true,auto:false}).side,'left')
 for(const area of [a.workArea,b.workArea,{x:90,y:-90,width:23,height:28}]){
   for(const small of [false,true])for(const x of [0,.2,.5,.87,1])for(const y of [0,.2,.5,.87,1]){
     const r=side.bounds(area,small,{...settings,x,y})
     assert(r.x>=area.x&&r.y>=area.y&&r.x+r.width<=area.x+area.width&&r.y+r.height<=area.y+area.height)
     if(small){
       assert.equal(r.width,Math.min(32,area.width))
       assert.equal(r.height,Math.min(side.lineLength(size)+12,area.height))
     }
   }
 }
}
console.log('PASS 450 bounds cases for floating and expanded sizes, free positioning and pinning')
const wake=side.watch(true),hide=side.watch(false)
assert(!wake(0,true));assert(!wake(1000,true));assert(!wake(1100,false))
assert(!wake(1110,true));assert(!wake(1459,true));assert(wake(1460,true))
assert(!hide(100,false));assert(!hide(1200,false,true));assert(!hide(1300,false))
assert(!hide(2400,true));assert(!hide(2500,false));assert(hide(3600,false))
console.log('PASS manual fold re-entry guard, dwell, busy hold and delayed collapse')
const {DatabaseSync}=require('node:sqlite')
const dbPath=require('node:path').join(fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'pane-placement-')),'fixture.db')
let db=new DatabaseSync(dbPath)
const saved=side.configure(right,{snap:true,auto:true,size:32})
side.storage(db).save(saved)
db.close()
db=new DatabaseSync(dbPath)
assert.deepEqual(side.storage(db).load(),saved)
assert.equal(side.storage(db).loadDock(),null)
side.storage(db).saveDock(71)
assert.equal(side.storage(db).loadDock(),71)
assert.throws(()=>side.storage(db).saveDock('71'))
assert.deepEqual(side.storage(db).load(),saved)
side.storage(db).saveDock(null)
assert.equal(side.storage(db).loadDock(),null)
console.log('PASS independent Dock monitor preference and pointer fallback')
const history=side.storage(db)
assert.deepEqual(history.previous(),{size:40,snap:true,auto:false})
history.save({...saved,x:.1,display:91})
assert.deepEqual(history.previous(),{size:40,snap:true,auto:false})
history.save({...history.load(),size:48,snap:false})
assert.deepEqual(history.previous(),{size:32,snap:true,auto:true})
const restored=side.configure(history.load(),history.previous())
assert.equal(restored.display,91)
assert.equal(restored.x,.1)
assert.equal(restored.size,32)
console.log('PASS sidebar history survives restart and movement, preserves current display and position')
db.exec("UPDATE sidebar SET settings='{'")
assert.deepEqual(side.storage(db).load(),legacy)
{
 const {bind,storage}=require('./desktop/hotkey.cjs')
 const assigned=new Map()
 const registry={register(key,fn){if(assigned.has(key))return false;assigned.set(key,fn);return true},unregister:key=>assigned.delete(key)}
 assigned.set('CommandOrControl+Shift+Space','occupied')
 const store=storage(db)
 const manager=bind(registry,store,()=>{})
 assert.equal(manager.read().active,'Alt + Shift + 空格')
 assert.throws(()=>manager.apply('primary'),/占用/)
 assert.throws(()=>manager.apply('Ctrl+Z'))
 assert.equal(manager.apply('letter').active,'Ctrl + Alt + P')
 assert.equal(assigned.size,2)
 assert(!assigned.has('Alt+Shift+Space'))
 manager.apply('off')
 assert.equal(assigned.size,1)
 assert.equal(bind(registry,store,()=>{}).read().choice,'off')
 const fail=bind(registry,{load:()=>'off',save(){throw Error()}},()=>{})
 assert.throws(()=>fail.apply('letter'),/未保存/)
 assert.equal(assigned.size,1)
 const bindPicker=require('./desktop/hotkey.cjs').bindPicker
 let picks=0
 const picker=bindPicker(registry,store,()=>picks++)
 assert(!picker().enabled)
 assert(picker(true).active)
 assigned.get('Control+Alt+Shift+F')()
 assert.equal(picks,1)
 const second=bindPicker(registry,store,()=>{})
 assert(second().enabled&&!second().active)
 assert.throws(()=>second(true),/占用/)
 picker(false)
 assert.equal(assigned.size,1)
 assert(!store.picker())
 console.log('PASS file picker opt-in, trigger, occupied startup and unregister')
 console.log('PASS hotkey fallback, conflict, persisted tray-only and failed-save cleanup')
}
db.close()
console.log('PASS SQLite restart, preferred monitor and corrupt settings fallback')
{
 const src=fs.readFileSync('./desktop/main.cjs','utf8')
 const events=[],saved=[],bounds=[]
 let p={x:1900,y:521}
 const context=vm.createContext({dragWindow:null,sideWatch:null,sideDisplay:1,sidebar:side,placement:legacy,folded:true,dock:false,quitting:false,picking:false,
   screen:{getCursorScreenPoint:()=>p,getAllDisplays:()=>[a,b],getDisplayNearestPoint:()=>b,getPrimaryDisplay:()=>a},
   win:{webContents:{mainFrame:1,send:(...args)=>events.push(args)},getBounds:()=>position(a.workArea,true),setBounds:r=>bounds.push(r),setShape(){}},
   apps:{sidebar:{save:s=>saved.push(s)}},shortcut:false,clearInterval(){},setInterval(){assert.fail('fixed mode should not poll')}})
 vm.runInContext(src.slice(src.indexOf('function showSidebar'),src.indexOf('function watchDock')),context)
 const action=(action,id=1)=>context.sidebarAction({senderFrame:id},action)
 action('start',0);action('end');assert.equal(saved.length,0)
 action('start');p={x:-800,y:200};action('move');assert.equal(saved.length,0)
 action('cancel');assert.deepEqual(bounds.at(-1),position(a.workArea,true))
 p={x:1900,y:521};action('start');p={x:-800,y:200};action('move');action('end')
 assert.deepEqual(saved,[free]);assert.equal(events.length,1)
 context.barWin={webContents:{mainFrame:2}}
 action('start',2);action('end',2);assert.equal(saved.length,1)
 action('start');action('end');assert.equal(saved.length,2)
 console.log('PASS main-process gesture cancellation, one save per drop, sender check and Dock isolation')
}
{
 const src=fs.readFileSync('./desktop/renderer.js','utf8')
 const calls=[],nodes={},events={}
 let modal=false,time=2000
 const $=id=>nodes[id]??={setPointerCapture(){},addEventListener(k,fn){this[k]=fn}}
 const listen=(k,fn)=>{events[k]=fn}
 const ctx=vm.createContext({$,clearTimeout,Date:{now:()=>time},window:{addEventListener:listen},busy:false,dragApp:null,
   document:{addEventListener:listen,querySelector:()=>modal,hasFocus:()=>false},
   api:{autoFold:f=>{events.auto=f},sidebarError(){},fold:(...args)=>calls.push(args),sidebar:a=>calls.push(a)}})
 vm.runInContext(src.slice(src.indexOf('let placement='),src.indexOf('api.layout(')),ctx)
 const btn=$('edge'),down={button:0,pointerId:2,isPrimary:true,screenX:100,screenY:200}
 btn.onpointerdown(down)
 btn.onpointermove({...down,screenX:104})
 events.auto(false)
 btn.onpointermove({...down,screenX:106})
 btn.onpointerup({...down,type:'pointerup'})
 btn.click({detail:1,preventDefault(){},stopImmediatePropagation(){calls.push('blocked')}})
 assert.deepEqual(calls,['start','move','end','blocked'])
 calls.length=0
 btn.onpointerdown(down);events.blur()
 assert.deepEqual(calls,['start','cancel'])
 calls.length=0
 btn.onclick()
 events.dragover();time+=1400;events.auto(true)
 time+=500;modal=true;events.auto(true)
 modal=false;ctx.busy=true;events.auto(true)
 ctx.busy=false;ctx.dragApp={};events.auto(true)
 ctx.dragApp=null;events.auto(true)
 assert.deepEqual(calls,[[false],[true,true]])
 console.log('PASS renderer click versus drag, blur cancel, file hover, dialog, sort and busy guards')
}

{
 const src=fs.readFileSync('./desktop/renderer.js','utf8')
 const nodes={},$=id=>nodes[id]??={},sent=[]
 let callback
 const ctx={$,localStorage:{getItem:()=>null},delay:160,busy:false,dragApp:null,applications:true,document:{querySelector(){},addEventListener(){}},window:{addEventListener(){}},
   paint(){},note(){},api:{dock:v=>sent.push(['dock',v]),fold:v=>sent.push(['edge',v])},
   setTimeout(fn){callback=fn;return 1},clearTimeout(){callback=null}}
 vm.runInNewContext('let timer;'+src.slice(src.indexOf('function clearHover()'),src.indexOf("$('edge').ondrop=")),ctx)
 const event={preventDefault(){},dataTransfer:{types:['Files']}}
 $('panelKey').ondragover({...event,dataTransfer:{types:['text/plain']}})
 assert(!callback)
 $('panelKey').ondragover(event)
 $('panelKey').ondrop()
 assert(!callback)
 $('panelKey').ondragover(event);callback()
 $('edge').ondragover(event);callback()
 assert.deepEqual(sent,[['dock',false],['edge',false]])
 assert(!ctx.applications)
 callback=null;ctx.localStorage.getItem=()=>'off'
 $('edge').ondragover(event);assert(!callback)
 console.log('PASS drag dwell, immediate drop, text rejection and edge delivery')
}
