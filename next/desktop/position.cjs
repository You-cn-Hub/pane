module.exports=({x,y,width,height},folded,dock=false,studio=false)=>{
 if(dock&&!folded){
   const w=Math.min(width,974),h=Math.min(height,studio?590:198)
   return {x:x+Math.floor((width-w)/2),y:y+height-h,width:w,height:h}
 }
 const w=Math.min(width,folded?48:368),h=Math.min(height,folded?156:696)
 return {x:x+width-w,y:y+Math.floor((height-h)/2),width:w,height:h}
}

// Electron cursor positions and display bounds use device-independent pixels.
module.exports.nearDock=function nearDock(point,windowRect,bounds,asleep){
 const {x,y}=point
 const bottom=bounds.y+bounds.height
 if(x<bounds.x||x>=bounds.x+bounds.width||y<bounds.y||y>=bottom)return false
 const dx=Math.abs(x-windowRect.x-windowRect.width/2)
 const edge=windowRect.y+windowRect.height
 if(asleep)return dx<=Math.min(115,windowRect.width/2)&&
   ((y>=edge-12&&y<=edge)||y>=bottom-5)
 // Allow the pointer to travel back across the taskbar to the Dock.
 return dx<=windowRect.width/2&&y>=edge-148&&(y<=edge||dx<=115)
}
