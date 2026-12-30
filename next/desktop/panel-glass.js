'use strict'
;(()=>{
 const main=document.querySelector('main')
 window.panelGlass=()=>{
   const {skin,alpha,blur}=window.dockPreferences()
   main.dataset.glass=skin
   main.style.setProperty('--pane-fill',alpha+'%')
   main.style.setProperty('--pane-frost',blur*.3+'%')
   main.style.setProperty('--pane-softness',blur*.32+'px')
 }
 window.panelGlass()
})()
