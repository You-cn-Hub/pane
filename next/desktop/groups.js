'use strict'
const paneGroups={
 filters(apps=[],groups=[]){
   const used=new Set(groups.flatMap(g=>g.ids))
   return [
     {id:0,name:'全部',rows:apps},
     {id:-1,name:'星标',rows:apps.filter(a=>a.favorite)},
     {id:-2,name:'未分组',rows:apps.filter(a=>!used.has(a.id))},
     ...groups.map(g=>{
       const ids=new Set(g.ids)
       return {...g,rows:apps.filter(a=>ids.has(a.id))}
     })
   ]
 },
 view(apps,groups,id,anchors){
   const choices=this.filters(apps,groups)
   const active=choices.find(g=>g.id===id)||choices[0]
   const anchor=anchors[active.id]
   const index=active.rows.findIndex(a=>a.id===(anchor?.id??anchor))
   const fraction=index>=0&&Number.isFinite(anchor?.fraction)?Math.max(-.5,Math.min(.5,anchor.fraction)):0
   return {choices,active,index:Math.max(0,index),fraction}
 }
}
if(typeof module!=='undefined')module.exports=paneGroups
