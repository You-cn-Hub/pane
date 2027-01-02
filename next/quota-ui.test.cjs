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
   const page=await context.newPage()
   page.setDefaultTimeout(4000)
   page.on('pageerror',e=>errors.push(e.message))
   const actions=[]
   const {snapshot}=require('./desktop/codex.cjs')
   const primary={windowDurationMins:300,usedPercent:25,resetsAt:Math.floor(Date.now()/1000)+600}
   let payload
   await page.exposeFunction('queryQuota',action=>{
     actions.push(action)
     return action==='disconnect'?{status:'offline'}:{...snapshot(payload),connected:true}
   })
   await page.addInitScript(()=>{window.$=id=>document.getElementById(id);window.api={quota:window.queryQuota}})
   await page.goto('https://pane.invalid/index.html')
   await page.evaluate(()=>$('openQuota').click())
   assert.deepEqual(actions,[])
   async function load(fields,extra={}){
     payload={rateLimits:{primary,...fields},...extra}
     await page.evaluate(()=>$('quotaStart').onclick())
   }
   const line=id=>page.textContent('#'+id)
   await load({credits:{hasCredits:true,unlimited:false,balance:'12.3400'}})
   assert.match(await line('codexCredits'),/12\.3400/)
   await load({})
   assert.match(await line('codexCredits'),/未知/)
   assert.equal(await page.evaluate(()=>localStorage.length),0)
   console.log('PASS Chromium explicit credit read, unknown refresh, no persistence')
   await load({rateLimitReachedType:'workspace_member_usage_limit_reached',spendControlReached:true})
   assert.match(await line('codexLimits'),/成员用量.*支出上限/)
   assert.match(await line('quotaValue0'),/75%/)
   await load({})
   assert(await page.isHidden('#codexLimits'))
   console.log('PASS Chromium service limits alongside positive balance, cleared on refresh')
   const individualLimit={used:'0.05',limit:'1',unit:'usd',remainingPercent:95,resetsAt:primary.resetsAt}
   await load({individualLimit})
   assert.match(await line('codexSpend'),/0.05 USD.*1 USD.*95%/)
   await load({individualLimit:{...individualLimit,limit:'unlimited',remainingPercent:100}})
   assert.match(await line('codexSpend'),/未设上限/)
   assert(!/100%/.test(await line('codexSpend')))
   await load({individualLimit:{...individualLimit,resetsAt:1}})
   assert.match(await line('codexSpend'),/周期已结束/)
   console.log('PASS Chromium capped, uncapped and expired spend displays')
   const grants=(availableCount,credits)=>load({},{rateLimitResetCredits:{availableCount,credits}})
   await grants(3,[{expiresAt:primary.resetsAt,title:'secret'}])
   assert.match(await line('codexResetCredits'),/3.*已知最早到期.*明细不完整/)
   await grants(1,[{expiresAt:1}])
   assert.match(await line('codexResetCredits'),/已过期/)
   await grants(0,null)
   assert.match(await line('codexResetCredits'),/次数 · 0/)
   assert(actions.every(a=>['connect','refresh'].includes(a)))
   console.log('PASS Chromium reset count and expiry without redemption')
   await load({},{rateLimitsByLimitId:{codex:{primary},spark:{limitId:'spark',primary:{...primary,usedPercent:98}}}})
   assert.match(await line('codexBuckets'),/spark.*剩余 2%/)
   assert.match(await line('quotaValue0'),/75%/)
   await load({})
   assert(await page.isHidden('#codexBuckets'))
   console.log('PASS Chromium independent bucket does not replace Codex window')
   assert.deepEqual(errors,[])
 }finally{try{await browser?.close()}finally{process.chdir(cwd)}}
})()
