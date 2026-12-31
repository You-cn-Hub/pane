// All coordinates are Electron DIPs. Keep the centre relative to the work area,
// so a size change or a taskbar move cannot strand the wake handle.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi))
const fraction=(v,fallback)=>Number.isFinite(v)?clamp(v,0,1):fallback
function normalize(raw){
 const r=raw||{},snap=r.snap!==false
 return {
   display:Number.isSafeInteger(r.display)?r.display:null,
   x:fraction(r.x,1),y:fraction(r.y,.5),
   side:!snap?'free':['left','right','free'].includes(r.side)?r.side:'right',
   size:[32,40,48].includes(r.size)?r.size:40,snap,auto:r.auto===true
 }
}
function configure(old,options){
 const next=normalize({...old,size:options.size,snap:options.snap,auto:options.auto})
 if(next.snap&&!old.snap)next.side=next.x<.5?'left':'right'
 return next
}
function monitor(settings,displays,primary){
 return displays.find(d=>d.id===settings.display)||primary
}
// Preserve persisted size keys. The default line is the Dock's 88 DIP bar
// rotated vertically. Leave room for the glow and a wider pointer target.
function lineLength(size){return 88+2*(size-40)}
function bounds(area,small,s){
 const width=Math.min(area.width,small?32:368),height=Math.min(area.height,small?lineLength(s.size)+12:696)
 const left=s.side==='left'?0:s.side==='right'?area.width-width:s.x*area.width-width/2
 return {x:area.x+clamp(Math.round(left),0,area.width-width),
   y:area.y+clamp(Math.round(s.y*area.height-height/2),0,area.height-height),width,height}
}
function move(display,point,offset,small,s){
 const a=display.workArea,{width,height}=bounds(a,small,s)
 const x=clamp(point.x-offset.x-a.x,0,a.width-width)
 const y=clamp(point.y-offset.y-a.y,0,a.height-height)
 let side='free'
 if(s.snap&&Math.min(x,a.width-width-x)<=18)side=x<=(a.width-width)/2?'left':'right'
 return {...s,display:display.id,x:(x+width/2)/a.width,y:(y+height/2)/a.height,side}
}
// Windows clamps the native window to 32 DIP. Keep only the inner hit strip.
function strip(width,height,side){
 const w=Math.min(width,16)
 return {x:side==='right'?width-w:side==='left'?0:Math.floor((width-w)/2),y:0,width:w,height}
}
function inside(p,b,small,s){
 const r=small?strip(b.width,b.height,s.side):{x:0,y:0,width:b.width,height:b.height}
 return p.x>=b.x+r.x&&p.x<b.x+r.x+r.width&&p.y>=b.y&&p.y<b.y+r.height
}
function watch(small){
 let since=null,armed=!small
 return (now,inside,blocked)=>{
   // A manual collapse beneath the cursor must not immediately reopen.
   if(small&&!inside)armed=true
   if(!armed||blocked||inside!==small){since=null;return false}
   if(since===null)since=now
   if(now-since<(small?350:1100))return false
   since=null
   return true
 }
}
function storage(db){
 db.exec('CREATE TABLE IF NOT EXISTS sidebar(id INTEGER PRIMARY KEY CHECK(id=1),settings TEXT NOT NULL)')
 db.exec('CREATE TABLE IF NOT EXISTS dock_display(id INTEGER PRIMARY KEY CHECK(id=1),screen INTEGER)')
 const read=db.prepare('SELECT settings FROM sidebar WHERE id=1')
 const write=db.prepare('INSERT OR REPLACE INTO sidebar(id,settings) VALUES(1,?)')
 function stored(){
   try{return JSON.parse(read.get()?.settings||'null')}catch{return null}
 }
 function options({size,auto,snap}){return {size,auto,snap}}
 function previous(data){
   const p=data?.previous
   return [32,40,48].includes(p?.size)&&typeof p.snap==='boolean'&&typeof p.auto==='boolean'?options(p):null
 }
 return {
   load(){return normalize(stored())},
   previous(){return previous(stored())},
   loadDock(){
     const id=db.prepare('SELECT screen FROM dock_display WHERE id=1').get()?.screen
     return Number.isSafeInteger(id)?id:null
   },
   saveDock(id){
     if(id!==null&&!Number.isSafeInteger(id))throw Error('无效屏幕')
     db.prepare('INSERT OR REPLACE INTO dock_display VALUES(1,?)').run(id)
   },
   save(s){
     const data=stored(),before=normalize(data),next=normalize(s)
     const changed=before.size!==next.size||before.auto!==next.auto||before.snap!==next.snap
     const snapshot=changed?options(before):previous(data)
     if(snapshot)next.previous=snapshot
     write.run(JSON.stringify(next))
   }
 }
}
module.exports={strip,inside,lineLength,normalize,configure,monitor,bounds,move,watch,storage}
