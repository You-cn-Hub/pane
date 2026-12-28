'use strict'
const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('control',{editing:value=>ipcRenderer.send('control-editing',value),changed:fn=>ipcRenderer.on('preferences-changed',()=>fn()),access:(op,v)=>ipcRenderer.invoke('service-access',op,v),invoke:(op,v)=>ipcRenderer.invoke('control-action',op,v)})
