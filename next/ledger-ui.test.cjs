if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
;(async()=>{
 const cwd=process.cwd(),home=fs.realpathSync.native(require('node:os').tmpdir())
 process.chdir(home)
 let browser
 try{
   browser=await require('playwright-core').chromium.launch({executablePath:'/usr/bin/chromium',env:{...process.env,HOME:home,TMPDIR:'/proc/'+process.pid+'/cwd'}})
   const context=await browser.newContext({viewport:{width:380,height:690}})
   const errors=[]
   await context.route('**/*',route=>{
     const name=new URL(route.request().url()).pathname.slice(1)
     if(/^(index\.html|quota\.js|[a-z-]+\.css)$/.test(name))return route.fulfill({path:path.join(cwd,'desktop',name)})
     return route.fulfill({body:'',contentType:'text/javascript'})
   })
   await context.addInitScript(()=>{
     window.$=id=>document.getElementById(id)
     window.api={quota:async()=>{throw Error('unexpected CLI')}}
   })
   const page=await context.newPage(),peer=await context.newPage()
   for(const p of [page,peer]){
     p.setDefaultTimeout(3500)
     p.on('pageerror',e=>errors.push(e.message))
     await p.goto('https://pane.invalid/index.html')
     await p.evaluate(()=>$('openQuota').click())
   }
   const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('usageLedger.v1')||'[]'))
   await page.click('#quotaBox details:last-of-type > summary')
   await page.fill('#planName','示例')
   await page.fill('#planPrice','19.90')
   await page.fill('#currency','CNY')
   await page.selectOption('#cycle','每月')
   await page.click('#planReview')
   await page.click('#costSave')
   assert.equal((await saved()).length,1)
   await peer.waitForSelector('#costList summary')
   const before=await saved()
   await page.click('#costList summary')
   await page.fill('#costList input','2032-02-29')
   page.once('dialog',d=>d.dismiss())
   await page.getByText('更新续费日…').click()
   assert.deepEqual(await saved(),before)
   page.once('dialog',d=>d.accept())
   await page.getByText('更新续费日…').click()
   const [updated]=await saved()
   assert.equal(updated.id,before[0].id)
   assert.equal(updated.rows[0].value,'CNY 19.90')
   assert(updated.rows[0].period.endsWith('2032-02-29'))
   console.log('PASS Chromium subscription renewal date cancellation and confirmed update')
   await page.fill('#planName','其他')
   await page.click('#planReview')
   await peer.evaluate(()=>localStorage.removeItem('usageLedger.v1'))
   await page.waitForSelector('#costSave',{state:'hidden'})
   assert.equal(await page.inputValue('#planName'),'其他')
   assert.equal((await saved()).length,0)
   console.log('PASS Chromium ledger sync, stale preview invalidated without losing draft')
   assert.deepEqual(errors,[])
 }finally{try{await browser?.close()}finally{process.chdir(cwd)}}
})()
