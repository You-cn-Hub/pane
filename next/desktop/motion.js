'use strict'
function dockMotion(){
 let x=0,goal=0,end=0,pitch=62,last=0,settle=0,tau=74
 const clamp=v=>Math.max(0,Math.min(end,v))
 return {
   tune(percent){tau=34+.8*percent},
   drag(value){
     x=goal=clamp(value)
     last=settle=0
     return x
   },
   size(step,extra,align=true){
     const index=align?Math.round(goal/pitch):goal/pitch
     pitch=step;end=extra*pitch
     x=goal=clamp(index*pitch);settle=last=0
   },
   move(amount,now,snap=true,align=true){
     // Discard unfinished travel when the user reverses direction.
     if((goal-x)*amount<0)goal=x
     goal=clamp(goal+amount)
     settle=align&&snap?now+Math.min(85,tau):0
     if(align&&!snap)goal=clamp(Math.round(goal/pitch)*pitch)
   },
   frame(now,reduced=false){
     if(settle&&now>=settle){
       goal=clamp(Math.round(goal/pitch)*pitch)
       settle=0
     }
     const dt=last?Math.min(64,Math.max(0,now-last)):16
     last=now
     x+=(goal-x)*(reduced?1:1-Math.exp(-dt/tau))
     if(Math.abs(goal-x)<.15)x=goal
     const active=x!==goal||!!settle
     if(!active)last=0
     return {x,end,active}
   }
 }
}
if(typeof module!=='undefined')module.exports=dockMotion
