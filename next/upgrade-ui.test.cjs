// Chromium settings entry with the real control-action handler and a simulated native picker.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const {chromium}=require('playwright-core')
const fixture=require('./upgrade.test.cjs')
async function test(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 const {home,dir,old,current,empty,db,close}=fixture()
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
       if(options.title==='确认导入网页'){
         assert.match(options.detail,/example[.]test/)
         assert(!options.detail.includes('file:///'))
       }else if(options.title==='确认导入暂存引用'){
         assert.match(options.message,/检查所选 2 条路径/)
         assert.match(options.detail,/selected.txt/)
         assert.match(options.detail,/destination/)
         assert(!options.detail.includes('other.txt'))
       }else if(options.title==='确认导入应用'){
         assert.match(options.message,/检查所选 1 个入口/)
         assert.match(options.detail,/按下列顺序追加/)
         assert.match(options.detail,/shell:MyComputerFolder/)
         assert(!options.detail.includes('RecycleBinFolder'))
       }else if(options.title==='确认补齐收藏'){
         assert.match(options.message,/所选 1 个应用移入星标区/)
         assert.match(options.detail,/MyComputerFolder/)
         assert(!options.detail.includes('RecycleBinFolder'))
       }else if(options.title==='撤销分组导入'){
         assert.match(options.detail,/Studio/)
         assert.doesNotMatch(options.detail,/NotSelected/)
       }else {
         assert.match(options.message,/新增 1 个分组和 1 条成员关系/)
         assert.match(options.detail,/Studio/)
         assert.doesNotMatch(options.detail,/NotSelected/)
       }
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
     if(op==='read')return {dock:{skin:'crystal',alpha:22},edge:{size:40,snap:false,auto:false},delay:160}
     assert(['undoGroups','inspectUpgrade','importGroups','importApps','importFavorites','importShelf','importWeb'].includes(op))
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
   assert.match(await page.locator('#backup').textContent(),/选择旧版 PaneData.*导入应用.*重新预览.*分组、收藏和暂存引用/)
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
   db(old,"INSERT INTO collections VALUES(6,'Studio'),(7,'NotSelected'); INSERT INTO membership VALUES(6,3)")
   picks.push(old,old,old)
   const apply=page.locator('#importGroups')
   await button.click()
   await apply.waitFor()
   const studio=page.locator('#groupChoices input[value="Studio"]')
   assert(await apply.isDisabled())
   assert.match(await page.locator('#groupChoices').textContent(),/Studio · 可关联 1 个应用/)
   await studio.check()
   await apply.click()
   await page.locator('#status').filter({hasText:'已取消导入'}).waitFor()
   assert.equal(reloads,0)
   assert.equal(fs.readdirSync(current).length,2)
   await button.click()
   await studio.check()
   await apply.click()
   await report.filter({hasText:'已新增 1 个分组'}).waitFor()
   assert.equal(reloads,1)
   assert.equal(fs.readdirSync(current).length,3)
   const undo=page.locator('#undoGroups')
   answers.push(0)
   await undo.click()
   await page.locator('#status').filter({hasText:'已取消撤销'}).waitFor()
   assert(await undo.isVisible())
   assert.equal(fs.readdirSync(current).length,3)
   await button.click()
   await report.filter({hasText:'可新增 1 个分组'}).waitFor()
   assert(await apply.isDisabled())
   assert(await undo.isHidden())
   assert.match((await action(event,'undoGroups')).error,/没有可撤销/)
   console.log('PASS cancel undo preserves import and re-preview expires the undo action')
   assert.equal(await studio.count(),0)
   assert.match(await page.locator('#groupChoices').textContent(),/NotSelected · 将创建空组/)
   console.log('PASS Chromium selected group only, empty group marked and unselected group left behind')
   assert(!await page.locator('#save').isDisabled())
   assert.deepEqual(answers,[])
   db(old,"ALTER TABLE apps ADD COLUMN kind TEXT; INSERT INTO apps(id,name,source,kind) VALUES(8,'Computer','shell:MyComputerFolder','shell'),(9,'Trash','shell:RecycleBinFolder','shell'); UPDATE apps SET sortKey=10-id WHERE id IN (8,9)")
   db(current,"ALTER TABLE apps ADD COLUMN kind TEXT; ALTER TABLE apps ADD COLUMN exe TEXT; ALTER TABLE apps ADD COLUMN args TEXT; ALTER TABLE apps ADD COLUMN cwd TEXT; ALTER TABLE apps ADD COLUMN review INTEGER DEFAULT 0; ALTER TABLE apps ADD COLUMN customIcon TEXT")
   answers.push(0,1)
   picks.push(old,old,old)
   const add=page.locator('#importApps'),chosen=page.locator('#upgradeChoices input[value="8"]')
   for(const expected of ['已取消导入','已新增 1 个应用']){
     await button.click()
     await chosen.waitFor()
     assert.equal(await page.locator('#upgradeChoices input').first().inputValue(),'9')
     assert.match(await page.locator('#upgradeApps').textContent(),/旧版列表顺序/)
     assert(await add.isDisabled())
     assert.equal(await page.locator('#upgradeChoices :checked').count(),0)
     await chosen.check()
     await add.click()
     await page.locator(expected==='已取消导入'?'#status':'#upgradeReport').filter({hasText:expected}).waitFor()
     assert.equal(reloads,expected==='已取消导入'?1:2)
   }
   await button.click()
   await report.filter({hasText:'应用候选 1'}).waitFor()
   assert.equal(await chosen.count(),0)
   assert.equal(await page.locator('#upgradeChoices input[value="9"]').count(),1)
   const overview=page.locator('#migration')
   await overview.getByRole('button',{name:'应用 1'}).click()
   assert.equal(await page.evaluate(()=>document.activeElement.textContent),'应用')
   await page.locator('#upgradeChoices input').check()
   await page.locator('#groupChoices input').click()
   assert.equal(await page.locator('#groupChoices input:checked').count(),0)
   assert.match(await overview.textContent(),/已选应用 1 项/)
   await page.locator('#resetChoices').click()
   assert(await add.isDisabled())
   await page.locator('#groupChoices input').check()
   assert(await apply.isEnabled())
   await page.locator('#resetChoices').click()
   console.log('PASS migration overview, keyboard destination, one category at a time and clear without writing')
   assert.deepEqual(answers,[])
   db(old,'UPDATE apps SET favorite=1 WHERE id IN (8,9)')
   answers.push(0,1)
   picks.push(old,old,old)
   const stars=page.locator('#importFavorites'),box=page.locator('#favoriteChoices input')
   for(const expected of ['已取消导入','已新增 1 个星标']){
     await button.click()
     await box.waitFor()
     assert(await stars.isDisabled())
     assert(!await box.isChecked())
     await box.check()
     assert(await add.isDisabled())
     await stars.click()
     await page.locator(expected==='已取消导入'?'#status':'#upgradeReport').filter({hasText:expected}).waitFor()
     assert.equal(reloads,expected==='已取消导入'?2:3)
   }
   await button.click()
   await report.filter({hasText:'可补齐收藏 0，本机已收藏 1'}).waitFor()
   assert(await stars.isHidden())
   assert.deepEqual(answers,[])
   console.log('PASS Chromium favorite opt-in, isolated selection, native confirmation stub, cancel, apply and re-preview')
   const {Shelf}=await import('./shelf.mjs')
   const path=require('node:path'),legacy=dir('old-shelf')
   const source=new Shelf(path.join(legacy,'p2-shelf'))
   const pin=path.join(home,'destination')
   fs.mkdirSync(pin)
   try{
     for(const name of ['selected.txt','other.txt']){
       const f=path.join(home,name)
       fs.writeFileSync(f,'test')
       source.add(f)
     }
     source.pin(pin)
   }finally{source.close()}
   db(current,"ALTER TABLE items ADD COLUMN stamp TEXT; ALTER TABLE items ADD COLUMN bytes INTEGER; ALTER TABLE pins ADD COLUMN token TEXT",'p2-shelf/shelf.db')
   answers.push(0,1)
   picks.push(legacy,legacy,legacy)
   const addRefs=page.locator('#importShelf')
   const refs=page.locator('#shelfChoices input')
   for(const expected of ['已取消导入','已追加暂存文件 1 个，固定目录 1 个']){
     await button.click()
     await refs.first().waitFor()
     assert.equal(await refs.count(),3)
     assert(await addRefs.isDisabled())
     await refs.nth(0).check()
     await refs.nth(2).check()
     await addRefs.click()
     await page.locator(expected==='已取消导入'?'#status':'#upgradeReport').filter({hasText:expected}).waitFor()
     assert.equal(reloads,expected==='已取消导入'?3:4)
   }
   await button.click()
   await report.filter({hasText:'引用候选 1'}).waitFor()
   assert.equal(await refs.count(),1)
   assert.deepEqual(fs.readdirSync(pin),[])
   assert.deepEqual(answers,[])
   assert.deepEqual(picks,[])
   console.log('PASS Chromium shelf-only profile, unchecked references, native confirmation stub, cancel, selected file and pin, re-preview')
   db(old,`CREATE TABLE sidebar(id INTEGER PRIMARY KEY,settings TEXT); INSERT INTO sidebar VALUES(1,'{"size":48,"snap":true,"auto":true}')`)
   picks.push(old)
   await button.click()
   const stage=page.locator('#stagePane')
   await stage.waitFor()
   assert(await stage.isDisabled())
   await page.locator('#cancel').click()
   await stage.click()
   assert.equal(await page.locator('#length').inputValue(),'48')
   assert(await page.locator('#edgeSnap').isChecked())
   assert(await page.locator('#edgeAuto').isChecked())
   await page.locator('#cancel').click()
   assert.equal(await page.locator('#length').inputValue(),'40')
   assert(!await page.locator('#edgeSnap').isChecked())
   console.log('PASS Chromium old sidebar draft, dirty guard and cancel')
   await page.locator('[data-id="backup"]').click()
   db(old,`CREATE TABLE bookmarks(id INTEGER PRIMARY KEY,title TEXT,url TEXT);
   INSERT INTO bookmarks VALUES(1,'Example','https://example.test/'),(2,'Duplicate','https://EXAMPLE.test'),(3,'Reject','file:///C:/private')`)
   picks.push(old,old,old)
   answers.push(0,1)
   for(const cancel of [true,false]){
     await button.click()
     const choices=page.locator('#webChoices input')
     await choices.first().waitFor()
     assert.equal(await choices.count(),1)
     assert(!await choices.first().isChecked())
     await choices.first().check()
     await page.locator('#importWeb').click()
     await page.getByText(cancel?'已取消导入':'网页收藏导入完成').waitFor()
   }
   await button.click()
   await page.getByText(/网页收藏 · 可选 0/).waitFor()
   assert(fs.readdirSync(current).some(n=>n.startsWith('applications.before-bookmarks-')))
   console.log('PASS Chromium bookmark consent, cancel, duplicate and unsafe scheme exclusion, backup and repeat')
   assert.deepEqual(errors,[])
   console.log('PASS Chromium unchecked app selection, cancel, explicit one-item import and duplicate exclusion')
   console.log('PASS Chromium settings search, controller sender guard, picker, report, cancel, error, draft preservation, explicit group consent and refresh')
 }finally{close();await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
