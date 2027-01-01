if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const dir='./desktop/'
const html=fs.readFileSync(dir+'index.html','utf8')
function element(tag,text=''){
 return {tag,dataset:{},textContent:text,children:[],style:{setProperty(){}},classList:{toggle(){},remove(){},add(){},contains(){return false}},
 get firstChild(){return this.children[0]},append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},
 setAttribute(k,v){this[k]=v},addEventListener(k,fn){this[k]=fn},focus(){},scrollIntoView(){},click(){this.onclick()},querySelector(){return this.children.find(b=>b['aria-pressed']==='true')}}
}
const nodes=new Map([...html.matchAll(/<([a-z]+)[^>]* id="([^"]+)"[^>]*>/g)].map(m=>[m[2],{...element(m[1]),hidden:m[0].includes('hidden')}]))
const $=id=>{assert(nodes.has(id),id);return nodes.get(id)}
for(const n of nodes.values())Object.defineProperty(n,'firstChild',{get(){return this.children[0]}})
$('dockFilter').append(element('span'))
const state={apps:Array.from({length:35},(_,i)=>({id:i+1,exe:'C:/apps/tool'+i+'.exe',name:'app'+i,favorite:i===0})),groups:[{id:1,name:'A',ids:[1,4,8]},{id:2,name:'B',ids:[]}]}
let now=1000,seq=0,frames=new Map(),storage=new Map(),managed=null
const ctx={changeAppIcon:a=>managed=[a.id,"icon"],state,element,$,appIcon:a=>element('span',a.name),busy:false,section(){},applyGroup:id=>managed=id,
 run:fn=>fn(),api:{dockRegion:r=>ctx.region=r,access(id,action){managed=[id,action]},sleep(){},dockReflow(fn){ctx.reflow=fn},appearance(){},dock(){}},document:{addEventListener(k,fn){this[k]=fn},querySelector(){return null},elementFromPoint(){return null}},
 window:{panePopup:{place(){},clear(){}},addEventListener(k,fn){this[k]=fn}},matchMedia:()=>({matches:false}),setInterval(){},clearTimeout,innerWidth:974,
 localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},performance:{now:()=>now},
 requestAnimationFrame:f=>{frames.set(++seq,f);return seq},cancelAnimationFrame:id=>frames.delete(id)}
function settle(){
 for(let i=0;frames.size&&i<150;i++){
  now+=16
  const callbacks=[...frames.values()];frames.clear()
  callbacks.forEach(f=>f(now))
 }
 assert.equal(frames.size,0);now+=300
}
function boot(){
 const context=vm.createContext({...ctx,dragApp:null,applications:false})
 const renderer=fs.readFileSync(dir+'renderer.js','utf8')
 vm.runInContext(renderer.slice(renderer.indexOf('function dropZone'),renderer.indexOf('document.ondragover')),context)
 for(const f of ['search.js','groups.js','motion.js','dock.js'])vm.runInContext(fs.readFileSync(dir+f,'utf8'),context,{filename:f})
 $('dock').hidden=false;ctx.window.dockLayout(true);settle()
}
function select(i){
 $('dockFilter').onclick();settle()
 assert(!$('dockGroups').hidden)
 $('groupChoices').children[i].onclick();settle()
 assert($('dockGroups').hidden)
}
const wheel=(dy,shiftKey=false)=>{$('deck').wheel({preventDefault(){},deltaY:dy,deltaX:0,deltaMode:0,shiftKey});settle()}
boot()
const strip=$('launchers')
$('rail').clientWidth=9*62
for(const [i,b] of strip.children.entries()){
 b.offsetLeft=i*62
 b.focus=()=>{ctx.document.activeElement=b;strip.onfocusin({target:b})}
}
strip.firstChild.click()
assert.deepEqual(managed,[1,'launchApp'])
strip.firstChild.oncontextmenu({preventDefault(){},shiftKey:true})
assert.deepEqual(managed,[1,'icon'])
strip.firstChild.oncontextmenu({preventDefault(){},shiftKey:false})
assert.deepEqual(managed,[1,'appMenu'])
managed=null
console.log('PASS Shift-context icon settings and app action menu')
let reloads=0
$('reload').onclick=()=>reloads++
ctx.document.keydown({key:'F5',preventDefault(){}})
ctx.document.keydown({key:'F5',repeat:true,preventDefault(){}})
assert.equal(reloads,1)
const nav=key=>ctx.document.keydown({key,preventDefault(){}})
nav('End');settle()
assert.equal(ctx.document.activeElement,strip.children[34])
assert.equal(strip.style.transform,'translate3d(-1612px,0,0)')
nav('PageUp');settle()
assert.equal(ctx.document.activeElement,strip.children[25])
nav('Home');nav('End');nav('Home');settle()
assert.equal(strip.style.transform,'translate3d(0px,0,0)')
nav('PageDown');settle()
assert.equal(ctx.document.activeElement,strip.children[9])
assert.equal(strip.style.transform,'translate3d(-558px,0,0)')
nav('PageDown');settle()
assert.equal(strip.style.transform,'translate3d(-1116px,0,0)')
nav('PageUp');settle()
assert.equal(strip.style.transform,'translate3d(-558px,0,0)')
nav('ArrowLeft');settle()
assert.equal(ctx.document.activeElement,strip.children[8])
nav('Home');settle()
console.log('PASS page, focus, bounds and quick reversal')
assert.equal(strip.children.length,35)
wheel(248);const scrolled=strip.style.transform
assert.equal(scrolled,'translate3d(-248px,0,0)')
select(3)
assert.deepEqual(Array.from(strip.children,b=>b['aria-label']),['app0','app3','app7'])
let picked=null
ctx.api.pick=(...args)=>{picked=args}
assert.equal($('dockAdd').hidden,false)
$('dockAdd').click()
assert.deepEqual(picked,[1,true,true])
select(4);assert.equal(strip.firstChild.firstChild.textContent,'＋')
assert.equal($('dockAdd').hidden,true)
strip.firstChild.click()
assert.deepEqual(picked,[2,true,true])
console.log('PASS Dock picker for populated and empty groups without leaving the Dock')
wheel(100,true);assert.equal(strip.style.transform,scrolled)
wheel(-100,true);assert.equal($('dockFilter').firstChild.textContent,'A')
boot();assert.equal($('dockFilter').firstChild.textContent,'A')
const input=$('dockQuery'),hits=$('dockHits')
const key=(key,opts={})=>ctx.document.keydown({key,target:input,preventDefault(){},...opts})
const type=q=>{input.value=q;input.oninput()}
key('f',{ctrlKey:true});settle()
assert(!$('dockGroups').hidden)
type('APP2');assert.equal(hits.children.length,11)
key('ArrowDown');key('Enter',{isComposing:true});key('Enter',{repeat:true});assert.equal(managed,null)
key('Enter');assert.deepEqual(managed,[21,'launchApp']);assert.equal(storage.get('dockGroup'),'1')
key('f',{ctrlKey:true});settle()
type('tool34.exe');assert.equal(hits.firstChild.firstChild.textContent,'app34')
type('missing');key('Enter');assert.equal(hits.children.length,0)
key('Escape');assert.equal(input.value,'');assert(!$('dockGroups').hidden)
key('Escape');assert($('dockGroups').hidden)
$('manageGroups').onclick();assert.equal(managed,1)
state.groups=[];ctx.window.drawDock();assert.equal(storage.get('dockGroup'),'0')
assert.equal(strip.style.transform,scrolled)
state.apps=[
 {id:1,name:'编辑器',exe:'C:/Stable/bin/edit.exe',source:'C:/Desktop/编辑器.lnk'},
 {id:2,name:'编辑器',exe:'C:/Nightly/bin/edit.exe',source:'D:/Desktop/编辑器.lnk'}]
ctx.window.drawDock()
assert.equal(strip.firstChild['aria-label'],'编辑器 · Stable\\bin\\edit.exe')
state.apps[1].exe=state.apps[0].exe
ctx.window.drawDock()
assert.equal(strip.children[1]['aria-label'],'编辑器 · 来源 D:\\Desktop')
key('f',{ctrlKey:true});settle();type('编辑器')
assert.equal(hits.firstChild.children[1].textContent,'来源 C:\\Desktop')
hits.children[1].click();assert.deepEqual(managed,[2,'launchApp'])
assert.equal($('dock').dataset.skin,'crystal')
for(const id of ['tint','studio','panelTint','panelLook'])assert(!nodes.has(id),id)
let opens=0
ctx.api.openControl=()=>{opens++}
$('customize').click()
$('customize').onclick({shiftKey:true})
assert.equal(opens,2)
console.log('PASS single glass setting entry even with Shift')
state.apps=Array.from({length:1000},(_,i)=>({id:i+1,name:'item'+i,exe:'item.exe'}))
ctx.window.drawDock();settle()
wheel(-1e5)
assert.equal(strip.style.transform,'translate3d(0px,0,0)')
let reads=0
$('rail').getBoundingClientRect=()=>{reads++;return {left:0,right:558}}
const hover=x=>strip.onpointermove({clientX:x,clientY:20,target:{closest:()=>null}})
for(let i=0;i<100;i++)hover(100+i)
assert.equal(frames.size,1)
settle();assert.equal(reads,1)
const zoomCount=()=>strip.children.filter(b=>b.firstChild.style.transform).length
assert(zoomCount()>0&&zoomCount()<=6)
hover(530);settle();assert(!strip.children[2].firstChild.style.transform)
hover(200);strip.onpointerleave();settle()
assert.equal(zoomCount(),0);assert.equal(reads,2)
hover(220);wheel(248);assert.equal(zoomCount(),0)
hover(31);settle();assert.match(strip.children[4].firstChild.style.transform,/scale\(1\.54\)/)
strip.setPointerCapture=()=>{}
const down=x=>strip.onpointerdown({pointerId:7,isPrimary:true,button:0,clientX:x})
const move=x=>{now+=16;strip.onpointermove({pointerId:7,clientX:x,clientY:12,target:{closest:()=>null}})}
const release=()=>{ctx.window.pointerup({pointerId:7,type:'pointerup'});settle()}
wheel(-1e5)
down(100);move(400);move(338)
assert.equal(strip.style.transform,'translate3d(-62px,0,0)')
now+=90;release()
assert.equal(strip.style.transform,'translate3d(-62px,0,0)')
down(400);move(280);move(160);move(168);release()
assert.equal(strip.style.transform,'translate3d(-248px,0,0)')
down(120);move(58);release()
assert.equal(strip.style.transform,'translate3d(-496px,0,0)')
down(100);move(38);ctx.window.pointercancel({type:'pointercancel',pointerId:7});settle()
assert.equal(strip.style.transform,'translate3d(-558px,0,0)')
console.log('PASS edge recovery, hold, reverse, glide and cancelled drag')
function apply(values){
 ctx.window.applyDockPreferences({...ctx.window.dockPreferences(),...values})
 settle()
}
assert.equal(ctx.window.dockPreferences().snap,true)
apply({snap:false})
wheel(-1e5);wheel(95)
const position=()=>Number(strip.style.transform.split('(')[1].split('px')[0])
assert.equal(position(),-95)
let springs=0,stopped=0
$('deck').offsetWidth=560
$('deck').animate=(frames,options)=>{
 assert.equal(options.pseudoElement,'::after')
 assert.equal(frames.at(-1).transform,'scaleX(1)')
 springs++
 return {cancel(){stopped++}}
}
select(1);assert.equal(zoomCount(),0)
select(0);assert(Math.abs(position()+95)<.01)
assert.equal(springs,2);assert.equal(stopped,1)
delete $('deck').animate
console.log('PASS centered glass animation interrupts without changing scroll')
boot();assert(!ctx.window.dockPreferences().snap);assert(Math.abs(position()+95)<.01)
down(100);move(89);now+=90;release()
assert(Math.abs(position()+106)<.01)
apply({snap:true})
assert.equal(position(),-124)
boot();assert.equal(position(),-124)
console.log('PASS free scrolling, fractional anchor, drag, group, restart and re-enable snap')
console.log('PASS 1000 items, one hover frame, bounded zoom, scroll offset and cancellation')
const preset={blur:52,skin:'pearl',dark:'jade',alpha:75,size:54,speed:130,inertia:25,auto:true,snap:false}
const crystal={skin:'crystal',dark:'crystal'}
for(const skin of ['onyx','jade','violet','pearl','smoke','crystal']){
 ctx.window.applyDockPreferences({...preset,skin})
 assert.deepEqual({...ctx.window.dockPreferences()},{...preset,...crystal})
 assert.equal($('dock').dataset.skin,'crystal')
 boot()
 assert.deepEqual({...ctx.window.dockPreferences()},{...preset,...crystal})
}
console.log('PASS portable Dock v1 skins converge to crystal without modifying other settings')
$('deck').offsetWidth=768;$('deck').offsetHeight=80
const legacy=JSON.stringify({skin:'jade',dark:'jade',alpha:87,size:48,speed:130,inertia:35,auto:true,snap:false})
for(const raw of ['{broken','null','[]',legacy]){
 storage.set('dockStyle',raw)
 boot()
 assert.equal(storage.get('dockStyle'),raw)
 assert(!storage.has('dockStyle.beforeBlur'))
}
assert.deepEqual({...ctx.window.dockPreferences()},{...JSON.parse(legacy),...crystal,blur:52})
assert.equal($('dock').dataset.skin,'crystal')
$('customize').onclick({shiftKey:true})
assert.equal(storage.get('dockStyle'),legacy)
assert(!storage.has('dockStyle.beforeBlur'))
apply({blur:79})
assert.equal(storage.get('dockStyle.beforeBlur'),legacy)
boot()
assert.deepEqual({...ctx.window.dockPreferences()},{...JSON.parse(legacy),...crystal,blur:79})
const old=JSON.stringify(preset)
storage.set('dockStyle',old)
boot()
assert.equal(storage.get('dockStyle'),old)
assert.equal($('dock').dataset.skin,'crystal')
apply({alpha:43})
assert.equal(storage.get('dockStyle.beforeJelly'),old)
assert.equal(storage.get('dockStyle.beforeBlur'),legacy)
console.log('PASS read-only boot, setup, first-save backup, repeat upgrade and restart')
storage.delete('dockStyle')
boot()
assert.deepEqual({...ctx.window.dockPreferences()},{...crystal,alpha:22,blur:52,speed:100,inertia:50,size:46,auto:false,snap:true})
apply({speed:130,alpha:9,blur:31})
assert.equal(ctx.region.width,768);assert.equal(ctx.region.height,80)
boot();assert.equal(ctx.window.dockPreferences().alpha,9);assert.equal(ctx.window.dockPreferences().blur,31)
apply({blur:0})
assert.equal(ctx.window.dockPreferences().blur,0);assert.equal(ctx.region.width,768)
const stored=storage.get('dockStyle')
key('f',{ctrlKey:true});settle();type('item2')
ctx.window.storage({key:'dockStyle',newValue:JSON.stringify({...preset,alpha:36,blur:37,size:56})})
settle()
assert.equal(ctx.window.dockPreferences().blur,37)
assert.equal(ctx.window.dockPreferences().size,56)
assert.equal($('dock').dataset.skin,'crystal')
assert.equal(storage.get('dockStyle'),stored)
console.log('PASS cross-window glass synchronization preserves active search without echo')
{
 const main=fs.readFileSync(dir+'main.cjs','utf8')
 const code=main.slice(main.indexOf('function dockTarget('),main.indexOf('function layout(value,'))
 const workArea={x:-1280,y:-260,width:1280,height:940}
 let bounds,relayout=0
 const sandbox={dockDisplay:null,passThrough(){},barShape:null,win:{isDestroyed:()=>false},shortcut:false,placement:{},studio:true,folded:false,position:require('./desktop/position.cjs'),
   screen:{getDisplayMatching:()=>({workArea})},layout(){relayout++},
   barWin:{isVisible:()=>true,getBounds:()=>({}),setBounds(v){bounds=v},
     webContents:{send(event){if(event==='layout')return;assert.equal(event,'dock-reflow');ctx.reflow()}}}}
 vm.runInNewContext(code,sandbox)
 sandbox.displayChanged();settle()
 assert.equal(relayout,1)
 assert.deepEqual(bounds,{x:-1127,y:90,width:974,height:590})
 assert.equal($('dockGroups').hidden,false)
 assert.equal(input.value,'item2')
 assert.equal(ctx.window.dockPreferences().blur,37)
 key('Escape');key('Escape');settle()
 assert($('dockGroups').hidden)
 sandbox.studio=false;sandbox.displayChanged()
 assert.equal(relayout,2)
 assert.equal(bounds.height,590,'Opening a menu must not resize the native Dock')
 const primary={id:1,scaleFactor:1,workArea:{x:0,y:0,width:1920,height:1040}}
 const side={id:2,scaleFactor:1.5,workArea}
 sandbox.sidebar=require('./desktop/sidebar.cjs')
 sandbox.dockDisplay=2
 sandbox.screen.getPrimaryDisplay=()=>primary
 sandbox.screen.getAllDisplays=()=>[primary,side]
 sandbox.displayChanged()
 assert.equal(bounds.x,-1127)
 sandbox.screen.getAllDisplays=()=>[primary]
 sandbox.displayChanged()
 assert.equal(bounds.x,473)
 assert.equal(sandbox.dockDisplay,2)
 sandbox.screen.getAllDisplays=()=>[side,primary]
 sandbox.displayChanged()
 assert.equal(bounds.x,-1127)
 assert.equal(bounds.y,90)
 console.log('PASS simulated 100/150 percent DIP placement, disconnect, reordered reconnect and negative origin')
 console.log('PASS display changes preserve Dock search and appearance on negative coordinates')
}
ctx.window.dockLayout(false);ctx.window.dockLayout(true);settle()
assert.equal(ctx.window.dockPreferences().blur,37)
const css=new Map()
$('dock').style.setProperty=(k,v)=>css.set(k,v)
apply({alpha:0,blur:0})
assert.equal(ctx.window.dockPreferences().blur,0);assert.equal(ctx.region.width,768)
assert.equal(css.get('--glass-fill'),'0%')
assert.equal(css.get('--glass-softness'),'0px')
apply({blur:42})
assert.equal(ctx.window.dockPreferences().blur,42)
assert.equal(css.get('--glass-fill'),'0%')
assert.equal(css.get('--glass-softness'),'13.44px')
apply({alpha:100,blur:100})
assert.equal(css.get('--glass-fill'),'100%')
assert.equal(css.get('--glass-softness'),'32px')
assert.equal(css.get('--frost'),'30%')
console.log('PASS independent glass and frost controls including both extremes')
{
const region=require('./desktop/position.cjs').dockRegion
const frame={width:974,height:198},box={width:445,height:80}
const hits=(x,y,g=box)=>region(frame,g).some(r=>x>=r.x&&y>=r.y&&x<r.x+r.width&&y<r.y+r.height)
assert(hits(486,145)&&hits(280,142)&&hits(680,150))
assert(!hits(264,105)&&!hits(708,184)&&!hits(120,142)&&!hits(485,65))
assert(hits(485,85,{...box,raised:true}))
assert(hits(485,65,{...box,extras:[{x:455,y:50,width:60,height:20}]}))
assert.deepEqual(region(frame,{...box,dialog:true}),[])
assert.equal(region(frame,{...box,width:9999}),null)
console.log('PASS native Dock hit region, transparent corners, hover, overlay and dialog')
}
console.log('PASS duplicate targets and shortcut origins')
console.log('PASS Dock renderer simulation: menu, wheel, empty group, anchor restore, reload, manage, fallback, search, IME, keyboard launch')

state.groups=[{id:1,name:"A",ids:[1]}]
boot()
select(3)
ctx.api.drop=(files,target,group,appDrop)=>managed=[files.length,target,group,appDrop]
const drop=()=>$('dock').ondrop({preventDefault(){},dataTransfer:{files:['a.lnk','b.exe']}})
drop()
assert.deepEqual(managed,[2,null,1,true])
$('dockFilter').onclick()
$('dockQuery').value='test'
drop()
assert.deepEqual(managed,[2,null,0,true])
console.log('PASS Dock single click, multi-drop group and global search fallback')

for(const count of [0,1]){
 state.apps=state.apps.slice(0,count)
 if(count)state.apps=[{id:1,name:'Solo',exe:'sample.exe'}]
 state.groups=[]
 storage.set('dockGroup','0')
 boot()
 assert.equal(strip.children.length,1)
 for(let size=32;size<=60;size+=2){
   const width=size+16
   $('rail').getBoundingClientRect=()=>({left:0,right:width})
   ctx.window.applyDockPreferences({...ctx.window.dockPreferences(),size})
   for(const x of [1,width/2,width-1]){
     hover(x);settle()
     const transform=strip.firstChild.firstChild.style.transform
     assert(transform.startsWith('translate(0px,'),transform)
     const scale=Number(transform.split('scale(')[1].split(')')[0])
     assert(scale>1&&scale*size<=width+8.001)
   }
   strip.onpointerleave();settle()
   assert.equal(strip.firstChild.firstChild.style.transform,'')
 }
}
console.log('PASS centred single icon and empty-group add button across all 15 sizes')

{
 const src=fs.readFileSync(dir+'renderer.js','utf8')
 const describe=vm.runInNewContext('('+src.slice(src.indexOf('function describeDockDrop'),src.indexOf('function dropZone'))+')')
 const result=describe([{id:1}],{added:[1,2,2],errors:['missing'],notice:'应用已导入'})
 assert.equal(result.message,'已暂存 1 项 · 已在架上 1 项 · 失败 1 项 · 应用已导入')
 assert(result.shelf)
 assert(!describe([],{added:[],errors:['missing']}).shelf)
 assert(!describe([],{added:[],errors:[],notice:'应用已导入'}).shelf)
 console.log('PASS Dock drop feedback for new, existing, mixed and rejected files')
}

{
 const {quick}=require('./desktop/search.js')
 const saved={apps:[{id:1,name:'音乐',exe:'C:/music.exe'}],
   rows:[{id:1,path:'D:/first/音乐.txt',availability:'已变化'},
     {id:2,path:'D:/second/音乐.txt',availability:'可用',state:'sending'},
     {id:3,path:'D:/second/hidden.txt',hidden:true},
     {id:4,path:'D:/音乐/readme.md',availability:'可用',state:'done'}],
   pins:['D:/音乐','D:/other'],disabled:['D:/音乐']}
 const snapshot=JSON.stringify(saved)
 assert.deepEqual(quick(saved,' 音乐 ').map(h=>h.type),['app','dir','file','file','file'])
 assert.deepEqual(quick(saved,'应用：YY').map(h=>h.app.id),[1])
 assert.deepEqual(quick(saved,'文件: 音乐.txt').map(h=>h.status),['已变化','待核对'])
 assert.equal(quick(saved,'FILE:second\\音乐')[0].id,2)
 assert.equal(quick(saved,'dir:音乐')[0].status,'不可用')
 assert.equal(quick(saved,'文件:readme')[0].status,'已复制')
 assert.equal(quick(saved,'D:\\second').length,1)
 assert.deepEqual(quick(saved,'hidden'),[])
 assert.deepEqual(quick(saved,'missing'),[])
 assert.deepEqual(quick(saved,' '),[])
 assert.equal(JSON.stringify(saved),snapshot)
 console.log('PASS Dock mixed quick search, name and path ranking, same IDs, scope filters, hidden and unavailable references')
}

{
 const {remember,quick}=require('./desktop/search.js')
 const app={type:'app',id:3,path:'C:/editor.exe'},dir={type:'dir',path:'D:/音乐'},file={type:'file',path:'D:/音乐.txt',id:3}
 const db={apps:[{id:3,name:'Editor',exe:app.path}],pins:[dir.path],rows:[{id:3,path:file.path,availability:'可用'}]}
 let last=[]
 for(const item of [dir,file,app,dir])last=remember(last,item)
 assert.deepEqual(quick(db,'最近：',last).map(r=>r.type),['dir','app','file'])
 assert.deepEqual(quick(db,'recent:yy',last).map(r=>r.type),['dir','file'])
 assert.equal(quick(db,'最近:文件:yy',last).length,1)
 assert.equal(quick(db,'最近:').length,0)
 db.rows[0].path='changed'
 assert.equal(quick(db,'最近:文件:',last).length,0)
 for(let i=0;i<30;i++)last=remember(last,{...dir,path:String(i)})
 assert.equal(last.length,20)
 console.log('PASS recent session history, stale IDs, scope and phonetic search')
}
