// Optional Chromium test with actual file worker, isolated renderer and simulated Electron transport.
if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
;(async()=>{
 const home=fs.realpathSync.native(require('node:os').tmpdir()),cwd=process.cwd()
 const core=require('./desktop/bridge.cjs')(home)
 const source=path.join(home,'原件.txt'),target=path.join(home,'固定')
 fs.mkdirSync(target)
 fs.writeFileSync(source,'双份核对')
 let browser
 try{
   await core.request({op:'pin',paths:[target]})
   const {added}=await core.request({op:'drop',paths:[source]})
   const {rows:[row]}=await core.request({op:'send',ids:added,target})
   const db=new (require('node:sqlite').DatabaseSync)(path.join(home,'shelf.db'))
   try{db.prepare('INSERT INTO pending_pairs VALUES(?,?)').run(row.id,row.batch)}finally{db.close()}
   const notices=[]
   const html=fs.readFileSync('desktop/index.html','utf8')
   const js=fs.readFileSync('desktop/renderer.js','utf8')
   const main=fs.readFileSync('desktop/main.cjs','utf8')
   const frame={send(){}}
   const handler=require('node:vm').runInNewContext("async(op,ids,token)=>{if(false){"+main.slice(main.indexOf(" }else if(op==='verifyPair'){"),main.indexOf(" }else if(op==='locateCopy'){"))+"}}",{event:{senderFrame:frame},require,core,notify:(...args)=>notices.push(args)})
   process.chdir(home)
   browser=await require('playwright-core').chromium.launch({executablePath:'/usr/bin/chromium',env:{...process.env,HOME:home,TMPDIR:'/proc/'+process.pid+'/cwd'},args:['--no-sandbox','--disable-crash-reporter']})
   const page=await browser.newPage({viewport:{width:390,height:620}})
   page.setDefaultTimeout(5000)
   await page.exposeFunction('verifyPair',(id,batch)=>handler('verifyPair',[id],batch))
   await page.setContent('<style>'+fs.readFileSync(path.join(cwd,'desktop/panel.css'),'utf8')+'</style>'+html.slice(html.indexOf('<dialog id="fileLocations"'),html.indexOf('<dialog id="conflict"')))
   await page.addScriptTag({content:'let busy=false;const $=id=>document.getElementById(id),api={verifyPair};'+js.slice(js.indexOf('let proofId='),js.indexOf('function paint(){'))})
   await page.evaluate(row=>fileLocations(row),row)
   await page.click('#verifyPair')
   await page.waitForFunction(()=>document.querySelector('#proofStatus').textContent.includes('本次核对一致'))
   assert((await page.textContent('#proofStatus')).includes(require('crypto').createHash('sha256').update('双份核对').digest('hex')))
   assert.equal(notices[0][1].verifiedPair.batch,row.batch)
   assert.equal((await core.request({op:'list'})).rows[0].keepBoth,undefined)
   fs.appendFileSync(row.output,'变化')
   await page.click('#verifyPair')
   await page.waitForFunction(()=>document.querySelector('#proofStatus').textContent.includes('未确认一致'))
   await page.click('#closeLocations')
   assert.equal(fs.readFileSync(source,'utf8'),'双份核对')
   assert.equal(fs.readFileSync(row.output,'utf8'),'双份核对变化')
   console.log('PASS Chromium location dialog, main handler and worker pair proof, change refusal')
 }finally{
   try{await browser?.close()}finally{process.chdir(cwd);await core.close()}
 }
})()
