module.exports=({x,y,width,height},folded,dock=false)=>{
 if(dock&&!folded){
   const w=Math.min(width,974),h=Math.min(height,590)
   return {x:x+Math.floor((width-w)/2),y:y+height-h,width:w,height:h}
 }
 const sidebar=require('./sidebar.cjs')
 return sidebar.bounds({x,y,width,height},folded,sidebar.normalize())
}

let hiddenTaskbar=false,fullscreen=null
module.exports.blocked=id=>fullscreen!==null&&id===fullscreen
module.exports.area=d=>hiddenTaskbar||module.exports.blocked(d.id)?d.bounds:d.workArea
module.exports.observe=function(line,screen){
 if(!/^[01]( -?\d+ -?\d+)?$/.test(line))return false
 const [hidden,x,y]=line.split(' ').map(Number)
 const id=x===undefined?null:screen.getDisplayNearestPoint(screen.screenToDipPoint({x,y})).id
 const changed=hiddenTaskbar!==!!hidden||fullscreen!==id
 hiddenTaskbar=!!hidden
 fullscreen=id
 return changed
}

// Electron cursor positions and display bounds use device-independent pixels.
module.exports.nearDock=function nearDock(point,windowRect,bounds,asleep){
 const {x,y}=point
 const bottom=bounds.y+bounds.height
 if(x<bounds.x||x>=bounds.x+bounds.width||y<bounds.y||y>=bottom)return false
 const dx=Math.abs(x-windowRect.x-windowRect.width/2)
 const edge=windowRect.y+windowRect.height
 if(asleep)return dx<=Math.min(115,windowRect.width/2)&&
   y>=edge-12&&y<edge
 // Keep an open Dock visible while crossing the taskbar.
 return dx<=windowRect.width/2&&y>=edge-148&&(y<=edge||dx<=115)
}

module.exports.dockRegion=function dockRegion(bounds,g){
 if(!g||!Number.isInteger(g.width)||!Number.isInteger(g.height)||g.width<48||g.width>bounds.width||g.height<60||g.height>98||g.height+13>bounds.height)return null
 if(g.dialog)return []
 const x=Math.floor((bounds.width-g.width)/2),y=bounds.height-13-g.height
 // Pad for fractional DIP centering and antialiasing. The surface alone draws the border.
 const rows=require('./glass.cjs').shape(g.width+4,g.height+4).map(r=>({...r,x:r.x+x-2,y:r.y+y-2}))
 if(g.raised)rows.push({x,y:y-36,width:g.width,height:36})
 if(Array.isArray(g.extras))for(const r of g.extras.slice(0,4)){
   if(!r||![r.x,r.y,r.width,r.height].every(Number.isSafeInteger)||r.width<=0||r.height<=0)continue
   const left=Math.max(0,r.x),top=Math.max(0,r.y)
   const width=Math.min(bounds.width,r.x+r.width)-left,height=Math.min(bounds.height,r.y+r.height)-top
   if(width>0&&height>0)rows.push({x:left,y:top,width,height})
 }
 return rows
}
