if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
// Optional Chromium integration test. Electron IPC is replaced by a bridge to the real relay.
const assert=require('node:assert/strict')

const {chromium}=require('playwright-core')
const fixture=require('./relay.test.cjs')
async function test(){
 const home=require('node:os').tmpdir(),cwd=process.cwd()
 process.chdir(home)
 const browser=await chromium.launch({env:process.platform==='linux'?{...process.env,HOME:home,TMPDIR:'/proc/'+process.pid+'/cwd'}:process.env,executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 const {mock,use,servers,endpoints,messages,errors}=fixture
 try{
   await mock('A');await mock('B')
   const panel=await browser.newPage({viewport:{width:360,height:720}})
   const settings=await browser.newPage()
   const calls=[]
   for(const page of [panel,settings]){
     page.setDefaultTimeout(4000)
     page.on('pageerror',e=>errors.push(e))
     await page.route('**/*',route=>{
       const name=new URL(route.request().url()).pathname.slice(1)
       if(/^(index|control)\.html$|^(control|agent|endpoint)\.js$|^[a-z-]+\.css$/.test(name))
         return route.fulfill({path:__dirname+'/desktop/'+name})
       return route.fulfill({body:'',contentType:'text/javascript'})
     })
   }
   await panel.exposeFunction('dispatch',async(action,value,id)=>{
     calls.push(action)
     const updates=[]
     const result=await use(action,value,item=>updates.push(panel.evaluate(([i,e])=>window.receive(i,e),[id,item])))
     await Promise.all(updates)
     return result
   })
   await panel.addInitScript(()=>{
     window.$=id=>document.getElementById(id)
     window.element=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text})
     window.api={agent:window.dispatch,agentItem:fn=>{window.receive=fn}}
   })
   await settings.exposeFunction('invoke',async(op,value)=>{
     if(op==='read')return {dock:{skin:'crystal',alpha:22},edge:{}}
     assert.deepEqual([op,value],['go','openAgent'])
     await panel.evaluate(()=>document.getElementById('openAgent').click())
     return true
   })
   await settings.addInitScript(()=>{window.control={invoke:window.invoke,changed(){},editing(){}}})
   const url=file=>'http://localhost/'+file+'.html'
   await panel.goto(url('index'))
   await settings.goto(url('control'))
   const query=settings.locator('#query')
   const field=name=>panel.locator('#agent'+name)
   async function open(term){
     await query.fill(term)
     await query.press('Enter')
     await field('Box').waitFor()
   }
   await open('AI 互联中心')
   assert.deepEqual(calls,[])
   for(const [slot,suffix] of [['A',''],['B','B']]){
     await field('Url'+suffix).fill(endpoints[slot])
     await field('Find'+suffix).click()
     await field('Card'+suffix).waitFor()
   }
   assert.equal(await field('Rounds').inputValue(),'1')
   await field('Text').fill('草稿')
   await field('Trust').check()
   await field('Text').fill('批准正文')
   assert(await field('Send').isDisabled())
   await field('Rounds').selectOption('3')
   await field('Trust').check()
   assert(await field('Send').isDisabled())
   await field('Share').check()
   await field('Send').click()
   await field('Text').fill('停止测试')
   fixture.setMode('wait')
   await field('Rounds').selectOption('4')
   await field('Trust').check()
   await field('Share').check()
   await field('Send').click()
   await field('Log').getByText('intermediate',{exact:false}).last().waitFor()
   await panel.waitForFunction(()=>document.getElementById('agentLog').textContent.split('intermediate').length>=4)
   assert.match(await field('Status').textContent(),/我 → A .*剩余 3 次/)
   await field('Stop').click()
   await field('Reset').waitFor()
   await panel.waitForFunction(()=>!document.getElementById('agentReset').disabled)
   assert.match(await field('Status').textContent(),/已停止后续发送 .*代理已确认取消/)
   await field('Reset').click()
   assert.deepEqual(messages.map(m=>m.slice(0,2)),[['A','批准正文'],['B','A-1'],['A','B-2'],['A','停止测试']])
   assert.equal(await field('Source').locator('option').count(),1)
   assert.equal(await field('Url').inputValue(),'')
   await field('Text').fill('旧草稿')
   await field('Trust').check()
   await field('Close').click()
   await open('/a2a')
   assert.equal(await field('Text').inputValue(),'')
   assert(!await field('Trust').isChecked())
   assert.deepEqual(calls,['discover','discover','send','send','stop','disconnect'])
   fixture.setMode('')
   for(const [slot,suffix] of [['A',''],['B','B']]){
     await field('Url'+suffix).fill(endpoints[slot])
     await field('Find'+suffix).click()
     await field('Card'+suffix).waitFor()
   }
   await panel.click('#division summary')
   await panel.fill('#taskA','第一项')
   await panel.fill('#taskB','第二项')
   await panel.check('#approveTasks')
   await panel.click('#divideSend')
   await panel.waitForFunction(()=>document.getElementById('divisionReport').textContent.includes('两项均已收到回复'))
   const report=await panel.textContent('#divisionReport')
   assert.match(report,/远端任务 task-A/)
   assert.match(report,/未返回任务编号/)
   assert(!/SECRET|context-/.test(report))
   console.log('PASS Chromium independent tasks with remote and direct reply labels')
   fixture.setMode('waitA')
   await panel.selectOption('#leader','B')
   await panel.check('#approveTasks')
   const count=messages.length
   await panel.click('#divideSend')
   await panel.waitForFunction(()=>document.getElementById('divisionReport').textContent.includes('第 2 项 · A → 我 · 回复'))
   await panel.click('#divideStop')
   await panel.waitForFunction(()=>document.getElementById('divisionReport').textContent.includes('代理已确认取消'))
   const halted=await panel.textContent('#divisionReport')
   assert(halted.includes('B-'+(count+1))&&halted.includes('task-A'))
   assert.equal(messages.length,count+2)
   assert(!await panel.isChecked('#approveTasks'))
   await field('Reset').click()
   assert.equal(await panel.textContent('#divisionReport'),'')
   console.log('PASS Chromium partial dispatch report, cancel confirmation, consent reset and clear')
   await settings.locator('#size').dispatchEvent('input')
   await query.fill('互联')
   await query.press('Enter')
   assert.match(await settings.locator('#status').textContent(),/请先保存/)
   assert.deepEqual(errors,[])
   console.log('PASS settings search, consent, bounded relay, stop, reset, reopen and draft guard')
 }finally{
   await use('disconnect')
   for(const s of servers){s.close();s.closeAllConnections()}
   await browser.close()
   process.chdir(cwd)
 }
}
test().catch(e=>{console.error(e);process.exitCode=1})
