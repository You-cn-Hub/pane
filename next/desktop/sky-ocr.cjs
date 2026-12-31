'use strict'
const fs=require('node:fs'),path=require('node:path')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
function rectangle(bounds,box,convert){
 if(!Array.isArray(box)||box.length!==4||!box.every(Number.isSafeInteger))return null
 const [x,y,w,h]=box
 if(x<0||y<0||w<8||h<8||x+w>bounds.width||y+h>bounds.height)return null
 const a=convert({x:bounds.x+x,y:bounds.y+y})
 const b=convert({x:bounds.x+x+w-1,y:bounds.y+y+h-1})
 const width=b.x-a.x+1,height=b.y-a.y+1
 if(width<8||height<8||width>4096||height>4096||width*height>10000000)return null
 return [a.x,a.y,width,height]
}
function engine(onLine,onClose){
 const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const code=fs.readFileSync(path.join(__dirname,'sky-ocr.ps1'),'utf8')
 const child=spawn(ps,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],
   {windowsHide:true,shell:false,stdio:['pipe','pipe','ignore']})
 child.stdin.on('error',()=>{})
 child.once('error',onClose)
 child.once('close',onClose)
 createInterface({input:child.stdout}).on('line',onLine)
 return child
}
function register({ipcMain,app,screen,BrowserWindow,clipboard}){
 let active
 function close(){if(active&&!active.isDestroyed())active.destroy()}
 for(const name of ['display-added','display-removed','display-metrics-changed'])screen.on(name,close)
 app.once('before-quit',close)
 return async function start(){
   if(active){active.focus();return}
   const area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
   const w=active=new BrowserWindow({...area,transparent:true,frame:false,hasShadow:false,show:false,skipTaskbar:true,
     resizable:false,movable:false,alwaysOnTop:true,webPreferences:{preload:path.join(__dirname,'sky-ocr-preload.cjs'),
     sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
   w.webContents.setWindowOpenHandler(()=>({action:'deny'}))
   w.webContents.on('will-navigate',e=>e.preventDefault())
   let phase='starting',child,timer,selection,text=''
   function schedule(fn,ms){clearTimeout(timer);timer=setTimeout(fn,ms)}
   function send(kind,value){if(!w.isDestroyed())w.webContents.send('ocr-state',kind,value)}
   function result(kind,value){
     if(w.isDestroyed())return
     if(phase!=='result'&&phase!=='reading'){
       const width=Math.min(464,area.width),height=Math.min(320,area.height)
       const clamp=(v,l,r)=>Math.max(l,Math.min(v,r))
       const x=clamp(area.x+(selection?.[0]??40),area.x,area.x+area.width-width)
       const y=clamp(area.y+(selection?.[1]??40)+(selection?.[3]??0)+12,area.y,area.y+area.height-height)
       w.setBounds({x,y,width,height})
       w.setMovable(true)
     }
     phase=kind==='busy'?'reading':'result'
     send(kind,value)
     w.show()
   }
   function fail(){
     if(active!==w||phase==='result'||w.isDestroyed())return
     clearTimeout(timer)
     child?.kill()
     result('error','无法完成识别，请检查 Windows OCR 语言包和屏幕权限。')
   }
   function receive(line){
     if(active!==w||w.isDestroyed())return
     if(line==='ready'&&phase==='starting'){
       phase='select'
       send('select')
       schedule(close,90000)
     }else if(line==='captured'&&phase==='capturing'){
       result('busy','正在本机识别…')
     }else if(phase==='reading'){
       try{
         const data=JSON.parse(line)
         if(typeof data.text!=='string'||data.text.length>100000)throw Error()
         clearTimeout(timer)
         text=data.text.trim()
         result(text?'text':'error',text||'没有识别到文字，请重新框选清晰的文字。')
       }catch{fail()}
     }
   }
   function input(e,op,box){
     if(active!==w||w.isDestroyed()||e.senderFrame!==w.webContents.mainFrame)return
     if(op==='close'){close();return}
     if(!w.isFocused())return
     if(op==='copy'&&phase==='result'&&text){clipboard.writeText(text);send('copied');return}
     if(op!=='select'||phase!=='select')return
     const rect=rectangle(w.getContentBounds(),box,p=>screen.dipToScreenPoint(p))
     if(!rect){send('retry','请重新框选，边长 8 至 4096 像素，总计不超过 1000 万像素。');return}
     selection=box
     phase='capturing'
     w.hide()
     schedule(()=>{
       if(!w.isDestroyed()&&phase==='capturing'){
         child.stdin.end(rect.join(',')+'\n')
         schedule(fail,18000)
       }
     },90)
   }
   w.on('blur',()=>{if(phase==='select'||phase==='starting')close()})
   w.webContents.once('render-process-gone',close)
   ipcMain.on('ocr-action',input)
   w.once('closed',()=>{
     ipcMain.removeListener('ocr-action',input)
     clearTimeout(timer)
     if(child&&child.exitCode===null)child.kill()
     if(active===w)active=null
     text=''
   })
   try{
     await w.loadFile(path.join(__dirname,'sky-ocr.html'))
     if(w.isDestroyed())return
     w.show()
     schedule(fail,12000)
     child=engine(receive,fail)
   }catch{if(!w.isDestroyed())close();throw Error('无法启动框选取字')}
 }
}
module.exports={register,rectangle,engine}
