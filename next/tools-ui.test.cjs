if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
// Optional Chromium integration test. Real dedicated worker with synthetic settings.
const assert=require('node:assert/strict')

const {chromium}=require('playwright-core')
async function test(){
 const home=require('node:os').tmpdir(),cwd=process.cwd()
 process.chdir(home)
 const browser=await chromium.launch({env:process.platform==='linux'?{...process.env,HOME:home,TMPDIR:'/proc/'+process.pid+'/cwd'}:process.env,executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 try{
   const page=await browser.newPage()
   page.setDefaultTimeout(4000)
   const errors=[],workers=[]
   page.on('worker',worker=>workers.push(worker.url()))
   page.on('pageerror',e=>errors.push(e))
   await page.route('**/*',route=>{
     const name=new URL(route.request().url()).pathname.slice(1)
     if(/^(control[.]html|(tools-worker|control|tools)[.]js|[a-z-]+[.]css)$/.test(name))
       return route.fulfill({path:__dirname+'/desktop/'+name})
     if(name==='access-ui.js')return route.fulfill({body:'',contentType:'text/javascript'})
     errors.push(name)
     return route.abort()
   })
   await page.addInitScript(()=>{window.control={invoke:async op=>{
     if(op==='read')return {dock:{skin:'crystal',alpha:22},edge:{}}
     throw Error(op)
   },changed(){},editing(){}}})
   await page.goto('http://localhost/control.html')
   await page.fill('#query','逐行去重')
   await page.press('#query','Enter')
   assert.equal(await page.inputValue('#toolChoice'),'')
   await page.selectOption('#toolChoice','unique')
   await page.fill('#toolText','甲')
   await page.check('#toolAllow')
   await page.fill('#toolText','甲\n乙\n甲')
   assert(await page.isDisabled('#toolRun'))
   assert.equal(workers.length,0)
   async function execute(){
     await page.check('#toolAllow')
     await page.click('#toolRun')
     await page.waitForSelector('#toolResult:visible')
     assert(!await page.isChecked('#toolAllow'))
     return page.inputValue('#toolResult')
   }
   assert.equal(await execute(),'甲\n乙')
   assert.equal(workers.length,1)
   await page.evaluate(()=>{window.createToolWorker=()=>{throw Error('synthetic')}})
   await page.check('#toolAllow')
   await page.click('#toolRun')
   assert.match(await page.textContent('#toolStatus'),/无法启动/)
   assert.equal(await page.inputValue('#toolResult'),'')
   await page.evaluate(()=>{window.createToolWorker=()=>({postMessage(){},terminate(){}})})
   await page.check('#toolAllow')
   await page.click('#toolRun')
   await page.waitForFunction(()=>document.getElementById('toolStatus').textContent.includes('超时'))
   assert(await page.isDisabled('#toolRun'))
   console.log('PASS injected worker startup failure and timeout revoke consent')
   await page.fill('#query','外观')
   assert.equal(await page.inputValue('#toolText'),'')
   assert.equal(await page.inputValue('#toolResult'),'')
   assert.deepEqual(errors,[])
   console.log('PASS Chromium search, default off, one-shot consent, local worker and clear on leave')
 }finally{
   await browser.close()
   process.chdir(cwd)
 }
}
test().catch(e=>{console.error(e);process.exitCode=1})
