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
     if(/^(index\.html|history\.js|[a-z-]+\.css)$/.test(name))return route.fulfill({path:path.join(cwd,'desktop',name)})
     return route.fulfill({body:'',contentType:'text/javascript'})
   })
   const page=await context.newPage()
   page.setDefaultTimeout(4000)
   page.on('pageerror',e=>errors.push(e.message))
   let receive,ready,history,copied,clock=Date.now()
   const actions=[]
   const options={base:home,profile:'ui',now:()=>clock,
     storage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).reverse(),decryptString:b=>b.reverse().toString()},
     copy:s=>{copied=s},notify(){},listen:(fn,ok)=>{receive=fn;ready=ok;return ()=>{}}}
   history=require('./desktop/history.cjs').create(options)
   try{
     await page.exposeFunction('invokeHistory',(op,id)=>{
       actions.push(op)
       const data=history.run(op,id)
       if(op==='on')ready()
       return data
     })
     await page.addInitScript(()=>{window.pane={history:window.invokeHistory,historyChanged:cb=>{window.redraw=cb}}})
     await page.goto('https://pane.invalid/index.html')
     assert.equal(actions.length,0)
     await page.evaluate(()=>document.querySelector('#clipOpen').click())
     const waitStatus=text=>page.waitForFunction(t=>document.querySelector('#clipStatus').textContent===t,text)
     await waitStatus('已关闭')
     await page.click('#clipToggle')
     await waitStatus('正在启动')
     receive('合成记录')
     await page.evaluate(()=>window.redraw())
     await waitStatus('记录中')
     const rows=page.locator('#clipRows')
     assert.match(await rows.textContent(),/合成记录/)
     await rows.getByText('复制',{exact:true}).click()
     await page.waitForFunction(()=>document.querySelector('#clipHint').textContent==='已复制')
     assert.equal(copied,'合成记录')
     await page.click('#clipToggle')
     await waitStatus('已暂停')
     receive('暂停期间')
     assert.equal(history.run('list').rows.length,1)
     console.log('PASS Chromium history entry, opt-in, SQLite, copy and pause')
     const decrypt=options.storage.decryptString
     options.storage.decryptString=b=>{
       const s=decrypt(b)
       if(s==='合成记录')throw Error('private')
       return s
     }
     await page.click('#clipToggle')
     await waitStatus('正在启动')
     receive('新记录')
     await page.evaluate(()=>window.redraw())
     await waitStatus('记录中')
     assert.match(await rows.textContent(),/新记录/)
     const bad=rows.locator('article').filter({hasText:'无法解密'})
     assert.equal(await bad.count(),1)
     assert.equal(await bad.getByText('复制',{exact:true}).count(),0)
     assert(!/private|合成记录/.test(await rows.textContent()))
     options.storage.decryptString=decrypt
     await page.evaluate(()=>window.redraw())
     assert.match(await rows.textContent(),/合成记录/)
     console.log('PASS unreadable newest row isolated, other records visible, retry recovers')
     const first=rows.locator('article').filter({hasText:'合成记录'})
     await first.getByText('收藏',{exact:true}).click()
     await first.getByText('取消收藏').waitFor()
     clock+=7*86400000
     page.once('dialog',d=>d.dismiss())
     await first.getByText('取消收藏').click()
     await page.waitForFunction(()=>document.querySelector('#clipHint').textContent==='已保留收藏')
     assert(history.run('list').rows[0].star)
     page.once('dialog',d=>d.accept())
     await first.getByText('取消收藏').click()
     await first.waitFor({state:'detached'})
     assert.equal(history.run('list').rows.length,0)
     console.log('PASS Chromium expired favorite preserved on dismissal, removed on confirmation')
     receive('失败前的内容')
     await page.evaluate(()=>window.redraw())
     assert.match(await rows.textContent(),/失败前的内容/)
     await page.evaluate(async()=>{
       const live=window.pane.history
       window.pane.history=()=>Promise.reject(Error('private'))
       await window.redraw()
       window.pane.history=live
     })
     assert.equal(await rows.textContent(),'')
     assert(await page.isDisabled('#clipToggle'))
     assert(await page.isVisible('#clipOff'))
     await page.fill('#clipQuery','失败')
     assert(!/失败前/.test(await rows.textContent()))
     await page.click('#clipRetry')
     await waitStatus('记录中')
     assert.match(await rows.textContent(),/失败前的内容/)
     assert.equal(actions.at(-1),'list')
     await page.fill('#clipQuery','')
     console.log('PASS failed refresh purges private preview and recovers by read only')
     const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
     receive('\0image:'+png)
     for(let i=0;i<30;i++)receive('排在图片前 '+i)
     await page.evaluate(()=>window.redraw())
     const img=rows.locator('img')
     assert.equal(await img.count(),1)
     assert(!actions.includes('previewImage'))
     await page.fill('#clipQuery','图片')
     await img.scrollIntoViewIfNeeded()
     await page.waitForFunction(()=>document.querySelector('#clipRows img')?.naturalWidth===1)
     assert.equal(actions.filter(a=>a==='previewImage').length,1)
     console.log('PASS Chromium offscreen image skipped, visible image fetched and rendered')
     for(let i=0;i<80;i++)receive('批量 '+i)
     await page.evaluate(()=>window.redraw())
     await page.fill('#clipQuery','')
     const articles=rows.locator('article')
     assert.equal(await articles.count(),40)
     assert(!/失败前/.test(await rows.textContent()))
     await page.click('#clipMore')
     assert.equal(await articles.count(),80)
     await page.fill('#clipQuery','失败前')
     assert.equal(await articles.count(),1)
     assert.match(await rows.textContent(),/失败前的内容/)
     assert(await page.isHidden('#clipMore'))
     await page.fill('#clipQuery','')
     assert.equal(await articles.count(),40)
     console.log('PASS Chromium initial 40 cards, load more and search beyond rendered items')
     for(let i=0;i<15;i++)receive('\0image:iVBORw0KGgo'+i)
     const selected=history.run('list').rows
     for(const item of selected.slice(0,100))history.run('star',item.id)
     for(const item of selected.slice(100).filter(r=>r.kind==='image')){
       history.run('star',selected[99].id)
       history.run('star',item.id)
     }
     let encrypted=0
     const encode=options.storage.encryptString
     options.storage.encryptString=s=>{encrypted++;return encode(s)}
     receive('\0image:iVBORw0KGgoNEW')
     assert.equal(encrypted,0)
     await page.evaluate(()=>window.redraw())
     const capacity=page.locator('#clipCapacity')
     assert.match(await capacity.textContent(),/16 张.*100 条/)
     await rows.getByText('取消收藏',{exact:true}).first().click()
     await capacity.waitFor({state:'hidden'})
     receive('\0image:iVBORw0KGgoNEW')
     assert.equal(encrypted,1)
     console.log('PASS protected image capacity avoids encryption and resumes after freeing a slot')
     assert.deepEqual(errors,[])
   }finally{history.close()}
 }finally{try{await browser?.close()}finally{process.chdir(cwd)}}
})()
