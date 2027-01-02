if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
;(async()=>{
 const cwd=process.cwd(),home=fs.realpathSync.native(require('node:os').tmpdir())
 process.chdir(home)
 let browser
 try{
   browser=await require('playwright-core').chromium.launch({executablePath:'/usr/bin/chromium',env:{...process.env,HOME:home,TMPDIR:'/proc/'+process.pid+'/cwd'}})
   const page=await browser.newPage({viewport:{width:380,height:700}})
   page.setDefaultTimeout(4000)
   const read=name=>fs.readFileSync(path.join(cwd,'desktop',name),'utf8')
   const js=read('renderer.js'),html=read('index.html')
   await page.setContent('<style>'+read('panel.css')+'</style>'+html.slice(html.indexOf('<dialog id="conflict"'),html.indexOf('<dialog id="helpHub"')))
   await page.addScriptTag({content:'const $=id=>document.getElementById(id);'+js.slice(js.indexOf('function element('),js.indexOf('function button('))+js.slice(js.indexOf('function askConflict('),js.indexOf('function openGuide('))})
   const open=()=>page.evaluate(()=>{
     const conflicts=[3,7].map(id=>({id,current:{path:'new/'+id,time:1},other:{path:'old/'+id,time:1,kind:'文件'}}))
     window.decision=askConflict({target:'target',conflicts})
   })
   const decision=()=>page.evaluate(()=>window.decision)
   await open()
   assert(await page.isHidden('#mixedKeep'))
   await page.locator('#pairs input').last().check()
   await page.click('#mixedKeep')
   assert.deepEqual(await decision(),[7])
   await open()
   await page.keyboard.press('Escape')
   assert.equal(await decision(),'cancel')
   for(const action of ['keep','skip']){
     await open()
     await page.click('#'+action)
     assert.equal(await decision(),action)
   }
   console.log('PASS Chromium mixed conflict selection, Escape, all keep and skip')
 }finally{try{await browser?.close()}finally{process.chdir(cwd)}}
})()
