'use strict'
;(()=>{
 const main=document.querySelector('main'),toggle=$('panelTint'),look=$('panelLook')
 let fallback=false
 function expand(open){
   look.hidden=!open
   toggle.setAttribute('aria-expanded',String(open))
 }
 function current(){
   const p=window.dockPreferences()
   return ['crystal','smoke'].includes(p.skin)?p:{...p,skin:'crystal',alpha:22,blur:52}
 }
 function change(patch){window.applyDockPreferences({...current(),...patch})}
 toggle.onclick=()=>expand(look.hidden)
 $('clearPane').onclick=()=>change({skin:'crystal'})
 $('darkPane').onclick=()=>change({skin:'smoke'})
 $('paneAlpha').oninput=e=>change({alpha:100-Number(e.target.value)})
 $('paneBlur').oninput=e=>change({blur:Number(e.target.value)})
 document.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&!look.hidden&&!document.querySelector('dialog[open]'))expand(false)
 })
 window.panelGlass=()=>{
   toggle.hidden=classic
   if(main.hidden||classic)expand(false)
   const {skin,alpha,blur}=current()
   main.dataset.glass=skin
   main.style.setProperty('--pane-fill',alpha+'%')
   for(const [id,on] of [['darkPane',skin==='smoke'],['clearPane',skin==='crystal']]){
     $(id).setAttribute('aria-pressed',String(on))
   }
   $('paneAlpha').value=100-alpha
   $('panePct').textContent=(100-alpha)+'%'
   $('paneBlur').value=blur
   $('paneBlurPct').textContent=blur+'%'
   $('paneBlur').disabled=fallback
   $('paneFallback').hidden=!fallback
   if(!main.hidden)api.glass({panel:true,blur:classic||fallback?0:blur})
 }
 api.glassUnavailable(()=>{fallback=true;window.panelGlass()})
 window.panelGlass()
})()
