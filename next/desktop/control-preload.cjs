'use strict'
const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('control',{changed:fn=>ipcRenderer.on('preferences-changed',()=>fn()),access:(op,v)=>ipcRenderer.invoke('service-access',op,v),invoke:(op,v)=>ipcRenderer.invoke('control-action',op,v)})
