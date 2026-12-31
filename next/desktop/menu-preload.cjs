const {ipcRenderer}=require('electron')
ipcRenderer.once('app-label',(_,name,pid)=>{
 const end=document.querySelector('#end')
 end.disabled=!pid
 document.querySelector('small').textContent=pid?'PID '+pid+' · 未保存内容会丢失':'没有唯一可安全结束的窗口'
 document.querySelector('span').textContent=name
 document.body.classList.add('open')
})
window.addEventListener('click',e=>{
 const b=e.target.closest('button')
 if(e.isTrusted&&b&&!b.disabled)ipcRenderer.send('app-choice',b.id)
})
window.addEventListener('keydown',e=>{
 if(e.key==='Escape')ipcRenderer.send('app-choice','cancel')
})
