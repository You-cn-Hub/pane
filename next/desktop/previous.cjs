const fs=require('node:fs/promises'),path=require('node:path')
// Only recognize direct siblings created by portable builds, verified staging or MSI profiles.
function release(name){
 const installed=/^0\.2\.([1-9]\d{0,4})-preview\.([1-9]\d{0,4})$/.exec(name)
 if(installed)return {installed:true,version:+installed[1],build:+installed[2]}
 const portable=/^P2\.([1-9]\d{0,4})$/.exec(name)||
   /^Pane-P2\.([1-9]\d{0,4})-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.exec(name)
 return portable?{installed:false,version:+portable[1],build:0}:null
}
function order(a,b){return b.version-a.version||b.build-a.build}
async function previous(current){
 const version=path.dirname(current),parent=path.dirname(version),n=release(path.basename(version))
 if(!n||path.basename(current)!=='PaneData'||parent===path.parse(parent).root||parent.startsWith('\\\\'))return []
 if((await fs.realpath(parent)).toLowerCase()!==parent.toLowerCase())return []
 const folder=async f=>(await fs.lstat(f)).isDirectory()&&(await fs.realpath(f)).toLowerCase()===f.toLowerCase()
 const file=async f=>{try{const st=await fs.lstat(f);return st.isFile()&&st.nlink===1&&st.size>0}catch{return false}}
 const candidates=(await fs.readdir(parent)).map(name=>({name,v:release(name)}))
   .filter(x=>x.v&&x.v.installed===n.installed&&order(x.v,n)>0)
   .sort((a,b)=>order(a.v,b.v)||a.name.localeCompare(b.name)).slice(0,100)
 const found=[]
 for(const {name} of candidates){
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
