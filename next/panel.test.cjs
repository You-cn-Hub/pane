if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const {shape,backdrop}=require('./desktop/glass.cjs')
const assert=require('node:assert/strict')
const rect={width:368,height:696}
for(const side of ['left','right','free']){
 const top=shape(368,696,side)[0]
 assert.equal(top.x===0,side==='left')
 assert.equal(top.x+top.width===368,side==='right')
}
let visible,bounds,opacity,pos={...rect,x:-800,y:100}
class Layer{
 constructor(o){assert.equal(o.thickFrame,false)}
 isDestroyed(){return false}
 setIgnoreMouseEvents(v){assert(v)}
 setBackgroundMaterial(m){assert.equal(m,'acrylic')}
 setShape(rows){assert(rows.length)}
 setBounds(b){bounds=b}
 setOpacity(a){opacity=a}
 isVisible(){return visible}
 hide(){visible=false}
 showInactive(){visible=true}
}
const layer=backdrop({isVisible:()=>true,isMinimized:()=>false,getBounds:()=>pos,moveTop(){}},Layer,true)
const panel={...rect,side:'left',blur:65}
layer.update(panel)
assert(visible);assert.equal(opacity,.65);assert.deepEqual(bounds,pos)
pos={...pos,x:45,y:60}
layer.update({...panel,side:'free'})
assert.deepEqual(bounds,pos)
layer.update({...panel,blur:0});assert(!visible)
layer.update({...panel,width:360});assert(!visible)
console.log('PASS Pane acrylic follows bounds, respects docked corners, zero blur and invalid sizes')

const read=file=>require('node:fs').readFileSync('desktop/'+file,'utf8')
assert.doesNotMatch(read('main.cjs'),/\.backdrop\(|setBackgroundMaterial\(/)
assert.doesNotMatch(read('panel-glass.js'),/api\.glass/)
assert.match(read('panel.css'),/main\{[^}]*border-radius:var\(--p-radius\)/)
assert.doesNotMatch(read('panel.css'),/data-side=[^\]]+\] main\{[^}]*border-radius/)
console.log('PASS Pane uses one rounded surface on both edges and when floating')
const html=read('index.html')
assert.match(html,/<header>[^]*?id="addMenu"[^>]*popovertarget="imports"[^]*?id="moreMenu"[^]*?<\/header>/)
const navigation=html.match(/<div id="actions">([^]*?)<\/div>/)[1]
assert.deepEqual([...navigation.matchAll(/<button id="(\w+)"/g)].map(m=>m[1]),['apps','files','openInbox'])
console.log('PASS header holds imports and navigation contains only the three workspace tabs')
