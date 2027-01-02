'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {version}=require('./package.json')
const {label,tag}=require('./portable.cjs').release(version)
const names=['zip','msi'].map(ext=>'Pane-Next-'+label+'-win-x64.'+ext)
function metadata(dir,commit){
 assert(/^[0-9a-f]{40}$/.test(commit),'Expected full source commit')
 assert(fs.lstatSync(dir).isDirectory(),'Expected directory')
 const files=names.map((name,i)=>{
   const file=path.join(dir,name),info=fs.lstatSync(file)
   assert(info.isFile()&&info.nlink===1&&info.size>=8&&info.size<=350*1024**2,'Invalid artifact')
   const hash=createHash('sha256'),buf=Buffer.alloc(1024**2)
   const fd=fs.openSync(file,'r')
   let size=0
   try{
     let n
     while((n=fs.readSync(fd,buf))){
       if(!size)assert(buf.subarray(0,i?8:4).equals(Buffer.from(i?'d0cf11e0a1b11ae1':'504b0304','hex')),'Unexpected container')
       hash.update(buf.subarray(0,n));size+=n
     }
     assert.equal(size,info.size)
   }finally{fs.closeSync(fd)}
   return {name,size,sha256:hash.digest('hex')}
 })
 return {version,tag,commit,platform:'win32-x64',files}
}
function pair(dir,commit,create=false){
 const info=metadata(dir,commit)
 const reports={
   'build.json':JSON.stringify(info,null,2)+'\n',
   'SHA256SUMS.txt':info.files.map(f=>f.sha256+'  '+f.name+'\n').join('')
 }
 assert.deepEqual(fs.readdirSync(dir).sort(),[...names,...(create?[]:Object.keys(reports))].sort(),'Unexpected package contents')
 for(const [name,text] of Object.entries(reports)){
   const file=path.join(dir,name)
   if(create)fs.writeFileSync(file,text,{flag:'wx'})
   const stat=fs.lstatSync(file)
   assert(stat.isFile()&&stat.nlink===1&&stat.size===Buffer.byteLength(text)&&fs.readFileSync(file,'utf8')===text,'Manifest mismatch')
 }
 return info
}
module.exports={pair,names}
if(require.main===module){
 const [, ,dir,sha]=process.argv
 if(!dir||!sha)throw Error('Usage: node preview-pair.cjs <folder> <trusted commit SHA>')
 console.log(JSON.stringify(pair(dir,sha),null,2))
}
