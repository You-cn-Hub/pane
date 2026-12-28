'use strict'
// The Windows acrylic surface sits behind the controls. Only this layer
// changes opacity, so even at full strength icons and text stay sharp.
function shape(width,height,side){
 const r=Math.min(side?20:25,Math.floor(Math.min(width,height)/2))
 const rows=[]
 for(let y=0;y<r;y++){
   const inset=Math.ceil(r-Math.sqrt(r*r-(r-y-.5)**2))
   for(const top of [y,height-1-y])rows.push({x:side==='left'?0:inset,y:top,width:width-(['left','right'].includes(side)?1:2)*inset,height:1})
 }
 if(height>2*r)rows.push({x:0,y:r,width,height:height-2*r})
 return rows.filter(row=>row.width>0)
}
function backdrop(owner,BaseWindow,enabled){
 let layer=null,last=null
 function hide(){
   if(layer&&!layer.isDestroyed())layer.hide()
   last=null
 }
 function close(){
   if(layer&&!layer.isDestroyed())layer.destroy()
   layer=null;last=null
 }
 function update(rect){
   if(!enabled||!rect||!owner.isVisible()||owner.isMinimized()){hide();return}
   const {width,height,blur,side}=rect
   const panel=['left','right','free'].includes(side)
   const outer=owner.getBounds()
   if(![width,height,blur].every(Number.isInteger)||width<48||width>outer.width||
      (panel?(height!==outer.height||width!==outer.width||height<48):height<60||height>98)||blur<1||blur>100){hide();return}
   const bounds=panel?outer:{x:outer.x+Math.round((outer.width-width)/2),y:outer.y+outer.height-height-13,width,height}
   try{
     if(!layer||layer.isDestroyed()){
       layer=new BaseWindow({...bounds,show:false,frame:false,thickFrame:false,focusable:false,skipTaskbar:true,
         alwaysOnTop:true,hasShadow:false,resizable:false,backgroundColor:'#00000000'})
       layer.setIgnoreMouseEvents(true)
       layer.setBackgroundMaterial('acrylic')
       last=null
     }
     if(!last||last.x!==bounds.x||last.y!==bounds.y||last.width!==width||last.height!==height||last.side!==side){
       layer.setBounds(bounds)
       layer.setShape(shape(width,height,side))
     }
     if(!last||last.blur!==blur)layer.setOpacity(blur/100)
     if(!layer.isVisible()){layer.showInactive();owner.moveTop()}
     last={...bounds,blur,side}
   }catch{
     close()
     enabled=false
     owner.webContents.send('glass-unavailable')
   }
 }
 return {update,hide,close}
}
module.exports={shape,backdrop}
