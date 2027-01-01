// Optional Linux smoke test: playwright-core on NODE_PATH and system Chromium.
if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
;(async()=>{
 const home=fs.realpathSync.native(require('node:os').tmpdir()),root=path.join(home,'synthetic')
 fs.mkdirSync(root)
 fs.writeFileSync(path.join(root,'one.md'),'中文命中')
 fs.writeFileSync(path.join(root,'two.md'),'other')
 const vault=require('./desktop/vault.cjs')()
 const disk=require('./desktop/note-index.cjs').store(home,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()})
 const cwd=process.cwd(),alias='/proc/'+process.pid+'/cwd'
 process.chdir(home)
 try{
 const browser=await require('playwright-core').chromium.launch({executablePath:'/usr/bin/chromium',env:{...process.env,HOME:home,TMPDIR:alias},args:['--no-sandbox','--disable-crash-reporter']})
 try{
   const page=await browser.newPage({viewport:{width:390,height:620}})
   page.setDefaultTimeout(4000)
   const renderer=fs.readFileSync(cwd+'/desktop/renderer.js','utf8')
   const html=fs.readFileSync(cwd+'/desktop/index.html','utf8')
   const logic=renderer.slice(renderer.indexOf('const draftNote='),renderer.indexOf("$('scene').onclick"))
   await page.exposeFunction('invoke',async(op,value)=>{
     if(op==='pickVault')return vault.scan(root)
     if(op==='buildIndex')return vault.build(disk,()=>true)
     if(op==='clearIndex'){vault.clear(disk);return {cleared:true}}
     if(op==='searchNotes')return vault.search(value)
     if(op==='cancelNotes')return vault.cancel(true)
     throw Error(op)
   })
   await page.route('**/*',route=>{
     const name=new URL(route.request().url()).pathname.slice(1)
     if(!name)return route.fulfill({contentType:'text/html',body:html.slice(0,html.indexOf('<body>'))+'<body><button id="quickNote">记笔记</button>'+html.slice(html.indexOf('<dialog id="noteBox"'),html.indexOf('<dialog id="sceneBox"'))+'<script src="ui.js"></script></body></html>'})
     if(name==='ui.js')return route.fulfill({contentType:'text/javascript',body:'let busy=false;const $=id=>document.getElementById(id),api=new Proxy({},{get:(_,op)=>value=>invoke(op,value)});'+logic})
     if(/^[a-z]+[.]css$/.test(name))return route.fulfill({contentType:'text/css',body:fs.readFileSync(cwd+'/desktop/'+name,'utf8')})
     return route.abort()
   })
   await page.goto('https://pane.invalid/')
   await page.click('#quickNote')
   await page.fill('#noteDraft','保留草稿')
   await page.click('#vaultPick')
   await page.waitForSelector('#buildIndex:enabled')
   assert.equal(disk.load().size,0)
   await page.click('#buildIndex')
   await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent.includes('已索引 2'))
   await page.fill('#vaultQuery','中文')
   await page.click('#bodySearch')
   await page.waitForFunction(()=>document.querySelector('#vaultResults').options.length===2)
   assert.equal(await page.locator('#vaultResults option').last().textContent(),'one.md')
   await page.click('#clearIndex')
   await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent.includes('已清除'))
   assert.equal(disk.load().size,0)
   assert.equal(await page.inputValue('#noteDraft'),'保留草稿')
   console.log('PASS Chromium note dialog, opt-in, body result, clear and draft')
 }finally{await browser.close()}
 }finally{process.chdir(cwd)}
})()
