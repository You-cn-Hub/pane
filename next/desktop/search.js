'use strict'
const paneSearch=(()=>{
 const collator=new Intl.Collator('zh-CN-u-co-pinyin')
 const marks=Array.from('阿八嚓搭蛾发噶哈击喀垃妈拿哦趴七然撒塌挖夕压匝')
 const letters='abcdefghjklmnopqrstwxyz'
 const cache=new Map()
 function initials(text){
   if(cache.has(text))return cache.get(text)
   const result=Array.from(text.replace(/音乐/g,'yy').replace(/重庆/g,'cq').replace(/银行/g,'yh').replace(/长城/g,'cc').toLowerCase()).map(c=>{
     if(!/\p{Script=Han}/u.test(c))return /[a-z0-9]/.test(c)?c:''
     let i=marks.length-1
     while(i>0&&collator.compare(c,marks[i])<0)i--
     return letters[i]
   }).join('')
   cache.set(text,result)
   return result
 }
 function filter(rows,q){
   if(!q)return rows
   const ranked=rows.map(a=>{
     const text=a.name.toLowerCase(),abbr=initials(a.name),file=(a.exe||a.source).toLowerCase()
     const score=text===q||abbr===q?0:text.startsWith(q)||abbr.startsWith(q)?1:text.includes(q)||abbr.includes(q)?2:file.includes(q)?3:4
     return {a,score}
   })
   return ranked.filter(r=>r.score<4).sort((a,b)=>a.score-b.score).map(r=>r.a)
 }
 function details(apps){
   const byName=new Map(),result=new Map()
   for(const a of apps){
     const key=a.name.toLowerCase()
     if(!byName.has(key))byName.set(key,[])
     byName.get(key).push(a)
   }
   for(const group of byName.values()){
     if(group.length<2)continue
     const targets=new Map()
     for(const a of group){
       const key=(a.exe||a.source).toLowerCase()
       targets.set(key,(targets.get(key)||0)+1)
     }
     const rows=group.map(a=>{
       const source=a.exe&&targets.get((a.exe||a.source).toLowerCase())>1&&a.source
       const parts=(source||a.exe||a.source).split(/[\\/]/)
       if(source)parts.pop()
       return {a,parts,origin:source?'来源 ':''}
     })
     for(const {a,parts,origin} of rows){
       let n=1
       while(n<parts.length&&rows.some(r=>r.a!==a&&r.origin===origin&&r.parts.slice(-n).join('/').toLowerCase()===parts.slice(-n).join('/').toLowerCase()))n++
       result.set(a.id,origin+parts.slice(-n).join('\\'))
     }
   }
   return result
 }
 function remember(list,item){
   return [item,...list.filter(i=>i.type!==item.type||i.id!==item.id||i.path!==item.path)].slice(0,20)
 }
 function quick(state,input,history=[],web=[]){
   let q=input.trim().toLowerCase()
   if(!q)return []
   const recent=/^(最近|recent)[:：]\s*/.exec(q)
   if(recent)q=q.slice(recent[0].length)
   const prefix=/^(应用|文件|目录|网页|app|file|dir|web)[:：]\s*/.exec(q)
   const scope=prefix?({应用:'app',文件:'file',目录:'dir',网页:'web'})[prefix[1]]||prefix[1]:null
   if(prefix)q=q.slice(prefix[0].length)
   const results=[]
   if(!scope||scope==='app'){
     for(const app of filter(state.apps||[],q))results.push({type:'app',app})
   }
   if(scope==='app'&&!recent)return results
   const needle=q.replaceAll('\\','/'),refs=[]
   function match(type,path,id,status){
     if(typeof path!=='string'||!path)return
     const normalized=path.replaceAll('\\','/')

     const name=normalized.split('/').filter(Boolean).pop()||path
     const label=name.toLowerCase()
     if(!normalized.toLowerCase().includes(needle)&&!(/^[a-z0-9]+$/.test(needle)&&initials(name).includes(needle)))return
     const rank=!needle||label===needle?0:label.startsWith(needle)?1:label.includes(needle)?2:3
     refs.push({type,path,id,name,status,rank})
   }
   if(!scope||scope==='file'){
     for(const r of state.rows||[]){
       if(r.hidden)continue
       const status=r.availability==='可用'?({done:'已复制',sending:'待核对',failed:'失败'})[r.state]:r.availability
       match('file',r.path,r.id,status)
     }
   }
   if(!scope||scope==='dir'){
     const disabled=new Set(state.disabled||[])
     for(const path of state.pins||[])match('dir',path,null,disabled.has(path)?'不可用':'')
   }
   if(!recent&&(!scope||scope==='web')){
     for(const row of web){
       const title=row.title.toLowerCase()
       if(title.includes(q)||row.url.toLowerCase().includes(q)||initials(row.title).includes(q))
         refs.push({type:'web',id:row.id,path:row.url,name:row.title,rank:title===q?0:2})
     }
   }
   const all=results.concat(refs.sort((a,b)=>a.rank-b.rank))
   if(!recent)return all
   return history.map(entry=>all.find(h=>entry.type===h.type&&(h.type==='app'?
     h.app.id===entry.id&&(h.app.exe||h.app.source)===entry.path:(h.type==='dir'||h.id===entry.id)&&h.path===entry.path))).filter(Boolean)
 }
 return {initials,filter,details,quick,remember}
})()
if(typeof module!=='undefined')module.exports=paneSearch
