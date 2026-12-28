// Optional browser test using an isolated storage origin and no Electron services.
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
async function test(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 try{
   const page=await browser.newPage()
   page.setDefaultTimeout(3500)
   const errors=[]
   page.on('pageerror',e=>errors.push(e))
   await page.route('**/*',route=>{
     const name=new URL(route.request().url()).pathname.slice(1)
     if(/^(index\.html|(motion|dock)\.js|[a-z-]+\.css)$/.test(name))
       return route.fulfill({path:__dirname+'/desktop/'+name})
     return route.fulfill({body:'',contentType:'text/javascript'})
   })
   const old={skin:'pearl',dark:'violet',size:54,alpha:87,speed:130,inertia:35,snap:false,auto:true}
   await page.addInitScript(raw=>{
     if(!localStorage.getItem('dockStyle'))localStorage.setItem('dockStyle',raw)
     window.$=id=>document.getElementById(id)
     window.element=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text})
     window.busy=false
     window.dropZone=()=>{}
     window.api={dock(){},sleep(){},dockRegion(){},appearance(){},openControl(){throw Error('expected quick editor')}}
     document.addEventListener('DOMContentLoaded',()=>{document.querySelector('main').hidden=true;$('dock').hidden=false})
   },JSON.stringify(old))
   await page.goto('http://localhost/index.html')
   const read=()=>page.evaluate(()=>window.dockPreferences())
   const raw=()=>page.evaluate(()=>localStorage.getItem('dockStyle'))
   assert.deepEqual(await read(),{...old,blur:52})
   assert.equal(await raw(),JSON.stringify(old))
   const edit=()=>page.click('#customize',{modifiers:['Shift']})
   await edit()
   await page.click('#resetGlass')
   assert.equal((await read()).skin,'crystal')
   await page.click('#cancelStyle')
   assert.equal(await raw(),JSON.stringify(old))
   await edit()
   await page.click('#doneStyle')
   assert.equal(await page.evaluate(()=>localStorage.getItem('dockStyle.beforeBlur')),JSON.stringify(old))
   await page.reload()
   assert.deepEqual(await read(),{...old,blur:52})
   await page.click('#tint')
   assert.equal((await read()).skin,'violet')
   assert.deepEqual(errors,[])
   console.log('PASS Chromium legacy Dock, Shift-click quick editor, cancel, save, restart and theme toggle')
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
