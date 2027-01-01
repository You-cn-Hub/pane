if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
// Exercise the real Dock picker and Pane shelf with an isolated Electron bridge.
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
async function test(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 try{
   const page=await browser.newPage({viewport:{width:920,height:650}})
   page.setDefaultTimeout(4000)
   const errors=[]
   page.on('pageerror',e=>errors.push(e))
   await page.route('**/*',route=>{
     const name=new URL(route.request().url()).pathname.slice(1)
     if(/^(index\.html|(renderer|groups|search|motion|popup|dock)\.js|[a-z-]+\.css)$/.test(name))
       return route.fulfill({path:__dirname+'/desktop/'+name})
     if(!name.endsWith('.js'))errors.push(name)
     return route.fulfill({body:'',contentType:'text/javascript'})
   })
   await page.addInitScript(()=>{
     const snapshot={apps:[{id:3,name:'音乐',exe:'C:/player.exe'}],groups:[],
       rows:['D:/old/音乐.txt','D:/new/音乐.txt','D:/secret/hidden.txt'].map((path,i)=>({
         path,id:i+3,state:'ready',bytes:5,availability:i?'可用':'不可用',hidden:i===2})),
       pins:['D:/safe','D:/音乐'],disabled:['D:/音乐'],added:[],results:[],errors:[]}
     window.calls=[]
     window.pane={list:async()=>snapshot,icon:async()=>null,layout:fn=>{window.show=fn},
       dock:bar=>window.show(false,'',bar),autoFold(){},focusSearch(){},sidebarError(){},
       welcome(){},appearance(){},sleep(){},dockRegion(){},
       access:async(...args)=>{window.calls.push(args)},open:async()=>{window.calls.push('open')},
       send:async()=>{window.calls.push('send')}}
   })
   await page.goto('http://localhost/index.html')
   await page.evaluate(()=>window.show(false,'',true))
   const query=page.locator('#dockQuery'),hits=page.locator('#dockHits button')
   const open=async()=>{
     await page.keyboard.press('Control+f')
     await query.waitFor()
   }
   await open()
   await query.fill('音乐')
   assert.equal(await hits.count(),4)
   await query.fill('hidden.txt')
   assert.equal(await hits.count(),0)
   await query.press('Enter')
   await query.fill('文件：音乐')
   assert.equal(await hits.count(),2)
   assert.match(await hits.first().textContent(),/不可用/)
   await query.press('ArrowUp')
   await query.press('Enter')
   assert.equal(await page.inputValue('#search'),'D:/new/音乐.txt')
   assert.equal(await page.locator('#items .row:focus').count(),1)
   assert.equal(await page.locator('#items :checked').count(),0)
   await page.locator('#items input').check()
   await page.evaluate(()=>window.show(false,'',true))
   await open()
   await query.fill('old/音乐')
   await hits.first().click()
   assert(await page.locator('#items .row button').first().isDisabled())
   assert.equal(await page.locator('#items :checked').count(),0)
   assert.match(await page.textContent('#count'),/隐藏已选 1/)
   await page.keyboard.press('Escape')
   assert.equal(await page.inputValue('#search'),'')
   assert.equal(await page.locator('#search:focus').count(),1)
   assert.equal(await page.locator('#items :checked').count(),1)
   assert.equal(await page.evaluate(()=>localStorage.getItem('target')),'D:/safe')
   await page.evaluate(()=>window.show(false,'',true))
   await open()
   await query.fill('目录:音乐')
   assert.equal(await hits.count(),1)
   await query.press('Enter')
   assert.equal(await page.locator('#pins .row:focus .target:disabled').count(),1)
   assert.equal(await page.locator('#items :checked').count(),1)
   assert.equal(await page.evaluate(()=>localStorage.getItem('target')),'D:/safe')
   await page.evaluate(()=>window.show(false,'',true))
   await open()
   await query.fill('yy')
   assert.equal(await hits.count(),4)
   await query.fill('应用:yy')
   assert.equal(await hits.count(),1)
   assert.deepEqual(await page.evaluate(()=>window.calls),[])
   await query.press('Enter')
   assert.deepEqual(await page.evaluate(()=>window.calls),[[3,'launchApp']])
   assert.deepEqual(errors,[])
   console.log('PASS Chromium Ctrl+F, type filters, stale file and pin focus, duplicate paths, no automatic actions and pinyin launch')
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
