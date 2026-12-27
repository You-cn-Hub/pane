module.exports=({x,y,width,height},folded,dock=false,studio=false)=>{
 if(dock&&!folded){
   const w=Math.min(width,974),h=Math.min(height,studio?506:198)
   return {x:x+Math.floor((width-w)/2),y:y+height-h,width:w,height:h}
 }
 const w=Math.min(width,folded?48:368),h=Math.min(height,folded?156:696)
 return {x:x+width-w,y:y+Math.floor((height-h)/2),width:w,height:h}
}
