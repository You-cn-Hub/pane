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
     const text=a.name.toLowerCase(),abbr=initials(a.name),file=a.exe.toLowerCase()
     const score=text===q||abbr===q?0:text.startsWith(q)||abbr.startsWith(q)?1:text.includes(q)||abbr.includes(q)?2:file.includes(q)?3:4
     return {a,score}
   })
   return ranked.filter(r=>r.score<4).sort((a,b)=>a.score-b.score).map(r=>r.a)
 }
 return {initials,filter}
})()
if(typeof module!=='undefined')module.exports=paneSearch
