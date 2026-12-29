const fs=require('node:fs/promises'),path=require('node:path')
const number=name=>Number(/^P2\.(\d{1,5})$/.exec(name)?.[1]||0)
async function previous(current){
 const version=path.dirname(current),parent=path.dirname(version),n=number(path.basename(version))
 if(!n||path.basename(current)!=='PaneData'||parent===path.parse(parent).root||parent.startsWith('\\\\'))return []
 if((await fs.realpath(parent)).toLowerCase()!==parent.toLowerCase())return []
 const folder=async f=>(await fs.lstat(f)).isDirectory()
 const file=async f=>{try{const st=await fs.lstat(f);return st.isFile()&&st.nlink===1&&st.size>0}catch{return false}}
 const candidates=(await fs.readdir(parent)).filter(s=>number(s)>0&&number(s)<n).sort((a,b)=>number(b)-number(a)).slice(0,100)
 const found=[]
 for(const name of candidates){
   const base=path.join(parent,name),source=path.join(base,'PaneData')
   try{
     if(!await folder(base)||!await folder(source))continue
     if(await file(path.join(source,'applications.db'))||
        await folder(path.join(source,'p2-shelf'))&&await file(path.join(source,'p2-shelf','shelf.db')))found.push({name,source})
   }catch{}
 }
 return found
}
module.exports=previous
