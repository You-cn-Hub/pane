if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
// Optional browser test using an isolated storage origin and no Electron services.
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
async function test(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 try{
   const context=await browser.newContext({viewport:{width:974,height:198}})
   const page=await context.newPage()
   page.setDefaultTimeout(3500)
   const errors=[]
   page.on('pageerror',e=>errors.push(e))
   await context.route('**/*',route=>{
     const name=new URL(route.request().url()).pathname.slice(1)
     if(/^((index|control)\.html|(motion|popup|dock|panel-glass|groups|search|control)\.js|[a-z-]+\.css)$/.test(name))
       return route.fulfill({path:__dirname+'/desktop/'+name})
     return route.fulfill({body:'',contentType:'text/javascript'})
   })
   const old={skin:'pearl',dark:'violet',size:54,alpha:87,speed:130,inertia:35,snap:false,auto:true}
   await context.addInitScript(raw=>{
     if(!localStorage.getItem('dockStyle'))localStorage.setItem('dockStyle',raw)
     if(location.pathname==='/control.html'){
       window.control={
         changed(){},editing(){},
         async invoke(op,v){
           const dock=JSON.parse(localStorage.getItem('dockStyle'))
           const state={mode:'glass',delay:320,edge:{size:40,auto:false,snap:true},dock,apps:3,files:0,release:'test'}
           if(op==='read')return state
           if(op!=='save')throw Error(op)
           window.saved=v
           return {...state,...v}
         }
       }
       return
     }
     window.$=id=>document.getElementById(id)
     window.element=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls})
     window.busy=false
     window.dropZone=()=>{}
     window.api={dock(){},sleep(){},dockRegion(){},appearance(){},openControl(){window.opens++}}
     window.state={apps:[],groups:[]}
     window.opens=0
     document.addEventListener('DOMContentLoaded',()=>{
       document.querySelector('main').hidden=true
       $('dock').hidden=false
       window.dockLayout(true)
     })
   },JSON.stringify(old))
   await page.goto('http://localhost/index.html')
   const read=()=>page.evaluate(()=>window.dockPreferences())
   const raw=()=>page.evaluate(()=>localStorage.getItem('dockStyle'))
   const expected={...old,skin:'crystal',dark:'crystal',blur:52}
   assert.deepEqual(await read(),expected)
   assert.equal(await raw(),JSON.stringify(old))
   assert.equal(await page.locator('#studio,#tint,#panelTint,#panelLook').count(),0)
   await page.click('#customize',{modifiers:['Shift']})
   await page.click('#customize')
   assert.equal(await page.evaluate(()=>window.opens),2)
   assert.equal(await raw(),JSON.stringify(old))
   await page.setViewportSize({width:974,height:590})
   await page.emulateMedia({reducedMotion:'no-preference'})
   const picker=await page.evaluate(()=>{
     state.apps=Array.from({length:36},(_,id)=>({id:id+1,name:'App '+id,exe:'app'+id+'.exe'}))
     window.appIcon=()=>element('span')
     window.drawDock()
     $('dockFilter').click()
     const box=$('dockGroups'),btn=$('dockFilter').getBoundingClientRect()
     return {start:box.offsetLeft+parseFloat(getComputedStyle(box).transformOrigin),
       trigger:btn.left+btn.width/2,animations:box.getAnimations().length}
   })
   assert(Math.abs(picker.trigger-picker.start)<1)
   assert.equal(picker.animations,1)
   await page.locator('#dockQuery').fill('App')
   await page.waitForFunction(()=>{
     const menu=$('dockGroups')
     return menu.offsetTop>0&&Math.abs(menu.offsetTop+menu.offsetHeight+12-$('deck').offsetTop)<2
   })
   await page.keyboard.press('Escape')
   assert.equal(await page.locator('#dockQuery').inputValue(),'')
   await page.keyboard.press('Escape')
   assert(await page.locator('#dockGroups').isHidden())
   await page.evaluate(()=>{
     window.moves=[]
     window.run=fn=>fn()
     api.move=(...args)=>moves.push(args)
     api.access=()=>moves.push('launched')
   })
   const icons=page.locator('#launchers button')
   const dragIcon=async(cancel,ratio)=>{
     const a=await icons.nth(0).boundingBox(),b=await icons.nth(2).boundingBox()
     await page.mouse.move(a.x+a.width/2,a.y+a.height/2)
     await page.keyboard.down('Alt')
     await page.mouse.down()
     await page.mouse.move(b.x+b.width*ratio,b.y+b.height/2,{steps:8})
     if(cancel)await page.keyboard.press('Escape')
     await page.mouse.up()
     await page.keyboard.up('Alt')
   }
   await dragIcon(true,.7)
   await dragIcon(false,.7)
   await dragIcon(false,.25)
   assert.deepEqual(await page.evaluate(()=>moves),[[1,3,true],[1,3,false]])
   console.log('PASS real Chromium Alt-drag left/right ordering, Escape cancellation and suppressed launches')
   await page.evaluate(()=>{state.apps=[];window.drawDock()})
   await page.setViewportSize({width:974,height:198})
   console.log('PASS Dock origin, result list height, two-stage Escape and animation')
   const settings=await context.newPage()
   settings.on('pageerror',e=>errors.push(e))
   settings.setDefaultTimeout(3500)
   await settings.setViewportSize({width:932,height:684})
   await settings.goto('http://localhost/control.html')
   assert.equal(await settings.locator('#mode,#skin').count(),0)
   assert.equal(await settings.inputValue('#alpha'),'13')
   assert.equal(await settings.inputValue('#blur'),'52')
   const slider=(id,n)=>settings.locator('#'+id).evaluate((el,n)=>{
     el.value=String(n)
     el.dispatchEvent(new Event('input'))
   },n)
   await slider('alpha',96)
   await slider('blur',79)
   assert.equal(await settings.locator('#glass').evaluate(el=>el.style.getPropertyValue('--fill')),'4%')
   assert.equal(await raw(),JSON.stringify(old))
   await settings.click('#cancel')
   assert.equal(await settings.inputValue('#alpha'),'13')
   assert.equal(await settings.inputValue('#blur'),'52')
   await slider('alpha',78)
   await slider('blur',36)
   await settings.click('#save')
   const saved=await settings.evaluate(()=>window.saved)
   assert.equal(saved.mode,'glass')
   assert.deepEqual(saved.dock,{...expected,alpha:22,blur:36})
   await page.evaluate(dock=>window.applyDockPreferences(dock),saved.dock)
   assert.equal(await page.evaluate(()=>localStorage.getItem('dockStyle.beforeBlur')),JSON.stringify(old))
   await page.reload()
   assert.deepEqual(await read(),saved.dock)
   assert.equal(await page.locator('main').evaluate(el=>el.style.getPropertyValue('--pane-fill')),'22%')
   for(const [target,selector,pseudo] of [[page,'#deck','::after'],[settings,'#glass',null]]){
     const effect=await target.locator(selector).evaluate((el,pseudo)=>{
       const css=getComputedStyle(el,pseudo)
       return [css.backgroundImage,css.boxShadow,css.backdropFilter]
     },pseudo)
     assert.match(effect[0],/gradient/)
     assert.match(effect[1],/inset/)
     assert.match(effect[2],/blur/)
   }
   await page.emulateMedia({reducedMotion:'reduce'})
   assert.equal(await page.locator('#customize').evaluate(el=>getComputedStyle(el).transitionDuration),'0s')
   assert.deepEqual(errors,[])
   console.log('PASS Chromium legacy migration, single glass surface, independent preview, cancel, apply and restart')
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
