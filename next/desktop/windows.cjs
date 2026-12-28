const path=require('node:path')
const {execFile}=require('node:child_process')
const systems=new Map([
 ['shell:MyComputerFolder','此电脑'],
 ['shell:RecycleBinFolder','回收站']
])
const prefix='shell:AppsFolder\\'
const packaged=/^[A-Za-z0-9.-]{3,50}_[A-Za-z0-9]{13}![A-Za-z0-9][A-Za-z0-9.-]{0,63}$/
function valid(kind,source){
 if(typeof source!=='string')return false
 if(kind==='shell')return systems.has(source)
 return kind==='store'&&source.startsWith(prefix)&&packaged.test(source.slice(prefix.length))
}
function parseStartApps(json){
 const parsed=JSON.parse(json.replace(/^\uFEFF/,''))
 const rows=new Map()
 for(const item of Array.isArray(parsed)?parsed:[parsed]){
   const appId=item?.AppID??item?.AppId
   if(typeof appId!=='string'||!packaged.test(appId)||typeof item.Name!=='string')continue
   const name=item.Name.trim(),key=appId.toLowerCase()
   if(name&&!rows.has(key))rows.set(key,{kind:'store',source:prefix+appId,name})
 }
 return [...rows.values()]
}
async function catalog(kind,run=execFile){
 if(kind==='shell')return [...systems].map(([source,name])=>({kind,source,name}))
 if(kind!=='store')throw Error('未知入口类型')
 const ps=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
 const script="$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); ConvertTo-Json -Compress -InputObject @(Get-StartApps | Select-Object Name,AppID)"
 const json=await new Promise((resolve,reject)=>run(ps,['-NoProfile','-NonInteractive','-Command',script],
   {windowsHide:true,shell:false,timeout:20000,maxBuffer:4194304},(err,out)=>err?reject(Error('无法读取开始菜单，请检查 Windows PowerShell 和 Get-StartApps 是否可用')):resolve(out)))
 return parseStartApps(json)
}
async function open(row,run=execFile){
 if(!valid(row.kind,row.source))throw Error('系统入口无效，请移除后重新添加')
 await new Promise((resolve,reject)=>run(path.join(__dirname,'IconReader.exe'),['--open-item',row.source],
   {windowsHide:true,shell:false,timeout:15000},err=>err?reject(Error('Windows 无法打开此入口，请检查应用是否仍已安装或重新添加')):resolve()))
}
module.exports={catalog,valid,open,parseStartApps}
