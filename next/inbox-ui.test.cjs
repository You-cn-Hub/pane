// Optional Linux smoke test: playwright-core on NODE_PATH and system Chromium.
if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
;(async()=>{
 const home=fs.realpathSync.native(require('node:os').tmpdir()),root=path.join(home,'synthetic')
 const cwd=process.cwd(),alias='/proc/'+process.pid+'/cwd'
 process.chdir(home)
 try{
 const browser=await require('playwright-core').chromium.launch({executablePath:'/usr/bin/chromium',env:{...process.env,HOME:home,TMPDIR:alias},args:['--no-sandbox','--disable-crash-reporter']})
 try{
   const page=await browser.newPage({viewport:{width:390,height:620}})
   page.setDefaultTimeout(5000)
   let writable=true,launches=0
   const gate=Promise.withResolvers(),started=Promise.withResolvers()
   const service=require('./desktop/inbox.cjs').create({dir:root,
     safeStorage:{isEncryptionAvailable:()=>writable,encryptString:s=>Buffer.from(s).reverse()},
     fetchMail:async()=>{started.resolve();await gate.promise;return []},
     local:async()=>[{key:1,time:10,appId:'Synthetic!App',title:'测试通知'}],
     launch:async()=>{if(blocked)throw Error('打开失败');launches++}})
   let blocked=true
   const state=await service.action('local',true)
   await page.exposeFunction('operate',async(op,value)=>{
     try{return await service.action(op,value)}catch(e){return {failure:e.message}}
   })
   const html=fs.readFileSync(cwd+'/desktop/index.html','utf8')
   await page.setContent(html.replace(/<script[^>]*>[\s\S]*?<\/script>|<meta[^>]*Content-Security-Policy[^>]*>/gi,''))
   await page.evaluate(()=>{
     window.$=id=>document.getElementById(id)
     window.element=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls})
     window.api={layout(){},inboxChanged(){},inbox:window.operate}
     window.floatKey=''
     window.isDock=false
   })
   await page.addScriptTag({path:cwd+'/desktop/inbox.js'})
   await page.evaluate(()=>$('openInbox').click())
   const card=page.locator('#feedRows button')
   await card.click()
   await page.waitForFunction(()=>$('inboxHealth').textContent==='打开失败')
   assert(await card.evaluate(b=>b.classList.contains('unread')))
   await service.action('source',{id:state.sources[0].id,enabled:false})
   blocked=false
   await card.click()
   await page.waitForFunction(()=>$('inboxHealth').textContent.includes('失效'))
   await service.action('resetSources')
   writable=false
   await card.click()
   await page.waitForFunction(()=>$('inboxHealth').textContent.includes('未保存已读'))
   assert(await card.evaluate(b=>b.classList.contains('unread')))
   writable=true
   await page.locator('#markVisible').click()
   await page.waitForFunction(()=>document.querySelector('#feedRows button:not(.unread)'))
   assert.equal(launches,1)
   console.log('PASS Chromium failed read save, manual recovery without relaunch')
   await card.click()
   await page.waitForFunction(()=>document.querySelector('#feedRows button:not(.unread)'))
   console.log('PASS Chromium inbox launch failure, hidden stale card and restored successful handoff')
   await page.evaluate(()=>{
     $('inboxSources').click()
     $('mailPass').value='synthetic'
     $('inbox').close()
     $('openInbox').click()
   })
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
   assert.equal(await page.inputValue('#mailPass'),'')
   assert(await page.evaluate(()=>$('inbox').open))
   console.log('PASS Chromium immediate reopen clears previous authorization draft')
   await page.evaluate(()=>$('inboxSources').click())
   await page.fill('#mailUser','previous@example.test')
   await page.fill('#mailHost','previous.example.test')
   await page.fill('#mailPass','synthetic')
   await page.fill('#mailHost','other.example.test')
   assert.equal(await page.inputValue('#mailPass'),'')
   assert.equal(await page.evaluate(()=>$('bindMail').checkValidity()),false)
   await page.fill('#mailPass','synthetic')
   await page.fill('#mailUser','first@example.test')
   assert.equal(await page.inputValue('#mailPass'),'')
   console.log('PASS Chromium changing host or mailbox clears previous code')
   await page.fill('#mailHost','imap.example.test')
   await page.fill('#mailPass','fixture')
   await page.click('#mailBind')
   await started.promise
   await page.fill('#mailUser','next@example.test')
   await page.fill('#mailHost','next.example.test')
   gate.resolve()
   await page.waitForFunction(()=>$('boundAccounts').textContent.includes('first@example.test')&&!$('inbox').hasAttribute('aria-busy'))
   assert.equal(await page.inputValue('#mailUser'),'next@example.test')
   assert.equal(await page.inputValue('#mailHost'),'next.example.test')
   assert.equal(await page.inputValue('#mailPass'),'')
   console.log('PASS Chromium delayed binding preserves next draft')
 }finally{await browser.close()}
 }finally{process.chdir(cwd)}
})()
