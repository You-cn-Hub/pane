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
 return {initials,filter,details}
})()
if(typeof module!=='undefined')module.exports=paneSearch
