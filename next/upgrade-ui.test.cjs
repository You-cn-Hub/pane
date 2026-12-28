// Chromium settings entry with the real control-action handler and a simulated native picker.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const {chromium}=require('playwright-core')
const fixture=require('./upgrade.test.cjs')
async function test(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 const {old,current,empty,close}=fixture()
 try{
   const page=await browser.newPage()
   page.setDefaultTimeout(4000)
   const errors=[],picks=[old,null,old,empty]
   page.on('pageerror',e=>errors.push(e))
   let action
   const electron={
     app:{getPath:()=>current},
     screen:{getDisplayMatching:()=>({workArea:{width:900,height:600,x:0,y:0}})},
     ipcMain:{on(){},handle(name,fn){assert.equal(name,'control-action');action=fn}},
     BrowserWindow:class{
       webContents={mainFrame:{},setWindowOpenHandler(){},on(){}}
       on(){} once(){} loadFile(){} setMenu(){}
     },
     dialog:{showOpenDialog:async(_,options)=>{
       assert.deepEqual([...options.properties],['openDirectory','dontAddToRecent'])
       const pick=picks.shift()
       return {canceled:!pick,filePaths:pick?[pick]:[]}
     }}
   }
   const mod={}
   vm.runInNewContext(fs.readFileSync('desktop/controller.cjs','utf8'),{
     module:mod,__dirname:__dirname+'/desktop',
     require:name=>name==='electron'?electron:name==='./upgrade.cjs'?require('./desktop/upgrade.cjs'):require(name)
   })
   const control=mod.exports({getBounds:()=>({})})
   control.open()
   const event={senderFrame:control.getWindow().webContents.mainFrame}
   assert.equal((await action({},'inspectUpgrade')).error,'无效窗口')
   await page.exposeFunction('invoke',(op,value)=>{
     if(op==='read')return {dock:{skin:'crystal',alpha:22},edge:{}}
     assert.equal(op,'inspectUpgrade')
     return action(event,op,value)
   })
   await page.addInitScript(()=>{window.control={invoke:window.invoke,changed(){},editing(){}}})
   await page.route('**/*',route=>{
     const name=new URL(route.request().url()).pathname.slice(1)
     if(/^(control\.(html|js)|[a-z-]+\.css)$/.test(name))return route.fulfill({path:__dirname+'/desktop/'+name})
     return route.fulfill({body:'',contentType:'text/javascript'})
   })
   await page.goto('http://localhost/control.html')
   await page.locator('#size').dispatchEvent('input')
   await page.fill('#query','升级预览')
   await page.press('#query','Enter')
   const button=page.locator('#inspectUpgrade'),report=page.locator('#upgradeReport')
   await button.waitFor()
   assert.equal(picks.length,4)
   for(const expected of ['同名不同来源 1','已取消检查','同路径 1','无法检查']){
     await button.click()
     const ok=expected.endsWith("1")
     await page.locator(ok?'#upgradeReport':'#status').filter({hasText:expected}).waitFor()
     assert.equal(await report.isVisible(),ok)
     assert(!await page.locator('#save').isDisabled())
     assert(!/private/.test(await report.textContent()))
   }
   assert.equal(picks.length,0)
   assert.deepEqual(errors,[])
   console.log('PASS Chromium settings search, controller sender guard, picker, report, cancel, error and draft preservation')
 }finally{close();await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
