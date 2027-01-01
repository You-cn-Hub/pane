if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const scene=require('./desktop/scene.cjs'),assert=require('node:assert/strict')
function testSceneDraft(){
 const source=require('fs').readFileSync('desktop/renderer.js','utf8')
 const nodes={},stored=new Map(),state={groups:[{id:5,name:'Studio',ids:[1,2]}],apps:[
   {id:1,sceneReady:true,exe:'editor.exe'},{id:2,sceneReady:true,exe:'draw.exe'}],pins:[]}
 const element=()=>({children:[],append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},
   querySelectorAll(){return this.children.map(i=>i.children[0]).filter(i=>i.checked)},showModal(){this.open=true},close(){this.open=false}})
 const $=key=>nodes[key]??=element()
 const key='scene-v1-5'
 const context={$,element,info:()=>'',state,busy:false,groupFilter:5,Option:class{},note(){},confirm:()=>false,
   localStorage:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)}}
 require('vm').runInNewContext(source.slice(source.indexOf("$('scene').onclick="),source.indexOf("$('newGroup').onclick=")),context)
 const open=()=>$('scene').onclick()
 open()
 $('sceneList').children[1].children[0].checked=false
 $('sceneSave').onclick()
 assert.deepEqual(JSON.parse(stored.get(key)).items,[{id:1,exe:'editor.exe'}])
 open()
 assert(!$('sceneList').children[1].children[0].checked)
 stored.set(key,'{"items":[]}')
 $('sceneSave').onclick()
 assert.match($('sceneInfo').textContent,/其他窗口/)
 assert.equal(stored.get(key),'{"items":[]}')
 $('sceneCancel').onclick()
 stored.set(key,'{"items":[{"id":1,"exe":"old.exe"}]}')
 open()
 assert.match($('sceneInfo').textContent,/不再匹配/)
 assert($('sceneSave').disabled)
 $('sceneList').children[1].children[0].checked=true
 $('sceneList').onchange()
 $('sceneSave').onclick()
 assert.match(stored.get(key),/old.exe/)
 console.log('PASS scene save without launch, restore, conflicting window and stale selection protection')
}
testSceneDraft()
;(async()=>{
 const calls=[],records=[null,{id:1,name:'Editor',kind:'exe',exe:'C:/demo/A.exe'},{id:2,kind:'lnk',exe:'c:/demo/a.exe'},{id:3,kind:'exe',name:'Review',exe:'C:/demo/B.exe',review:1}]
 const run=(ids,target='')=>scene({groupId:1,ids,target,expected:ids.map(id=>records[id]?.exe)},{verify:()=>true,apps:{groups:()=>[{id:1,ids:[1,2,3]}],get:i=>records[i]},pins:['project'],activate:r=>calls.push(r.id),open:p=>calls.push(p)})
 for(const ids of [[1,3],[1,4],[1,1],[],Array(9).fill(1)])await assert.rejects(run(ids))
 await assert.rejects(run([1],'unknown'))
 assert.deepEqual(calls,[])
 assert.match(await run([1,2],'project'),/合并/)
 assert.deepEqual(calls,[1,'project'])
 const options={apps:{groups:()=>[{id:1,ids:[1]}],get:i=>records[i]},pins:['folder'],activate:()=>calls.push('run'),open:()=>calls.push('open')}
 const request={groupId:1,ids:[1],target:'folder',expected:[records[1].exe]}
 await assert.rejects(scene({...request,expected:['changed']},options),/路径已变化/)
 await assert.rejects(scene(request,{...options,verify:()=>{throw Error('gone')}}),/gone/)
 assert.deepEqual(calls,[1,'project'])
 let checks=0
 assert.match(await scene(request,{...options,verify:()=>{if(++checks===2)throw Error('gone')}}),/未完成/)
 assert.deepEqual(calls,[1,'project','run'])
 console.log('PASS stale app paths, folder preflight before launches and directory replacement before open')
 console.log('PASS scene group restrictions, duplicate targets and pinned folders')
})()
