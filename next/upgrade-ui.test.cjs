// Chromium settings entry with the real control-action handler and a simulated native picker.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const {chromium}=require('playwright-core')
const fixture=require('./upgrade.test.cjs')
async function test(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 const {old,current,empty,db,close}=fixture()
 try{
   const page=await browser.newPage()
   page.setDefaultTimeout(4000)
   const errors=[],picks=[old,null,old,empty]
   page.on('pageerror',e=>errors.push(e))
   let action,reply,reloads=0
   const answers=[0,1]
   const owner={getBounds:()=>({}),isDestroyed:()=>false,webContents:{mainFrame:{},send:(channel,id,op,value)=>{
     assert.deepEqual([channel,op,value],['control-job','go','reload'])
     reloads++
     reply({senderFrame:owner.webContents.mainFrame},id,{})
   }}}
   const electron={
     app:{getPath:()=>current},
     screen:{getDisplayMatching:()=>({workArea:{width:900,height:600,x:0,y:0}})},
     ipcMain:{on(name,fn){if(name==='control-reply')reply=fn},handle(name,fn){assert.equal(name,'control-action');action=fn}},
     BrowserWindow:class{
       webContents={mainFrame:{},setWindowOpenHandler(){},on(){}}
       on(){} once(){} loadFile(){} setMenu(){}
     },
     dialog:{showMessageBox:async(_,options)=>{
       assert.equal(options.defaultId,0)
       assert.equal(options.cancelId,0)
       assert.match(options.message,/新增 1 个分组和 1 条成员关系/)
       return {response:answers.shift()}
     },showOpenDialog:async(_,options)=>{
       assert.deepEqual([...options.properties],['openDirectory','dontAddToRecent'])
       const pick=picks.shift()
       return {canceled:!pick,filePaths:pick?[pick]:[]}
     }}
   }
   const mod={}
   vm.runInNewContext(fs.readFileSync('desktop/controller.cjs','utf8'),{
     setTimeout,clearTimeout,module:mod,__dirname:__dirname+'/desktop',
     require:name=>name==='electron'?electron:name==='./upgrade.cjs'?require('./desktop/upgrade.cjs'):require(name)
   })
   const control=mod.exports(owner)
   control.open()
   const event={senderFrame:control.getWindow().webContents.mainFrame}
   assert.equal((await action({},'inspectUpgrade')).error,'无效窗口')
   await page.exposeFunction('invoke',(op,value)=>{
     if(op==='read')return {dock:{skin:'crystal',alpha:22},edge:{}}
     assert(['inspectUpgrade','importGroups'].includes(op))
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
   assert.match((await action(event,'importGroups','fake')).error,/重新预览/)
   db(old,"INSERT INTO collections VALUES(6,'Studio'); INSERT INTO membership VALUES(6,3)")
   picks.push(old,old,old)
   const apply=page.locator('#importGroups')
   await button.click()
   await apply.waitFor()
   assert.match(await report.textContent(),/将新增：Studio/)
   await apply.click()
   await page.locator('#status').filter({hasText:'已取消导入'}).waitFor()
   assert.equal(reloads,0)
   assert.equal(fs.readdirSync(current).length,2)
   await button.click()
   await apply.click()
   await report.filter({hasText:'已新增 1 个分组'}).waitFor()
   assert.equal(reloads,1)
   assert.equal(fs.readdirSync(current).length,3)
   await button.click()
   await report.filter({hasText:'可新增 0 个分组'}).waitFor()
   assert(await apply.isHidden())
   assert(!await page.locator('#save').isDisabled())
   assert.deepEqual(answers,[])
   assert.deepEqual(errors,[])
   console.log('PASS Chromium settings search, controller sender guard, picker, report, cancel, error, draft preservation, explicit group consent and refresh')
 }finally{close();await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
