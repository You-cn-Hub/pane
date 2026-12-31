const fs=require('node:fs'),path=require('node:path')
const {execFileSync}=require('node:child_process')
const {pathToFileURL}=require('node:url')
const runtime=`sky-plan.cjs sky-plan.json sky-ocr.cjs sky-ocr-preload.cjs sky-ocr.html sky-ocr.ps1 sky.cjs sky-ui.js sky.ps1 sky-label.html sky-label.js opensky/commands.js opensky/languages.js opensky/phrases.json opensky/shortcuts.js opensky/LICENSE update-watch.cjs releases.cjs unpack.ps1 activate.ps1 app-menu.cjs app-menu.html menu-preload.cjs scene.cjs focus.cjs Focus.exe IconReader.exe Picker.exe a2a.cjs access.cjs agent.js endpoint.js bridge.cjs codex.cjs config.mjs
conflicts.mjs floats.cjs workspace.js jelly.css popup.js dock.css dock.js glass.cjs groups.js guide.cjs icons.cjs index.html launcher.cjs main.cjs
motion.js panel-glass.js panel.css position.cjs preload.cjs quota.cjs quota.js relay.cjs renderer.js search.js sidebar.cjs
InboxStorage.exe inbox.cjs inbox.js inbox.css notifications.ps1 windows.cjs terminal.js upgrade.cjs previous.cjs bookmarks.cjs bookmarks.js vault.cjs capture.cjs controller.cjs control-preload.cjs control.html control.js control.css services.cjs access-ui.js access-ui.css worker.mjs`.split(/\s+/)
function release(version){
 const match=/^0\.(\d+)\.(\d+)-preview\.(\d+)$/.exec(version)
 if(!match)throw Error('Expected a preview package version')
 const label='P'+match[1]+'.'+match[2]
 return {label,tag:'next-'+label.toLowerCase()+'-preview.'+match[3]}
}
function stage(out,dist,src=__dirname){
 // Reserve a new directory, never merge a previous build or its PaneData.
 fs.mkdirSync(out)
 const app=path.join(out,'resources','app')
 fs.cpSync(dist,out,{recursive:true,filter:file=>!['default_app.asar','PaneData','app'].includes(path.basename(file))})
 fs.renameSync(path.join(out,'electron.exe'),path.join(out,'Pane-Next.exe'))
 fs.mkdirSync(path.join(app,'desktop','opensky'),{recursive:true})
 for(const file of ['shelf.mjs','package.json','package-lock.json','THIRD-PARTY-NOTICES.md',...runtime.map(n=>'desktop/'+n)]){
   const source=path.join(src,file)
   if(!fs.lstatSync(source).isFile()||!fs.statSync(source).size)throw Error('Invalid runtime file: '+file)
   fs.copyFileSync(source,path.join(app,file),fs.constants.COPYFILE_EXCL)
 }
 fs.writeFileSync(path.join(out,'resources','portable.flag'),'',{flag:'wx'})
 return app
}
async function verify(app){
 const lock=JSON.parse(fs.readFileSync(path.join(app,'package-lock.json'),'utf8'))
 const pkg=JSON.parse(fs.readFileSync(path.join(app,'package.json'),'utf8'))
 if(lock.version!==pkg.version||lock.packages[''].version!==pkg.version)throw Error('Version mismatch')
 for(const [dep,license] of [['@a2a-js/sdk','LICENSE'],['jose','LICENSE.md'],['imapflow','LICENSE.txt']]){
   const dir=path.join(app,'node_modules',dep)
   if(!fs.statSync(path.join(dir,license)).size||JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8')).version!==lock.packages['node_modules/'+dep].version)throw Error('Missing or mismatched '+dep)
 }
 const sdk=path.join(app,'node_modules/@a2a-js/sdk/dist')
 const [{JsonRpcTransportFactory},{A2A_PROTOCOL_VERSION}]=await Promise.all(['client/index.js','index.js'].map(f=>import(pathToFileURL(path.join(sdk,f)))))
 if(!JsonRpcTransportFactory||A2A_PROTOCOL_VERSION!=='1.0')throw Error('SDK import failed')
}
async function main(){
 const {label,tag}=release(require('./package.json').version)
 const notes=fs.readFileSync(path.join(__dirname,label+'.md'),'utf8').split('## 验证')[0]
 if(!notes.startsWith('# '+label+' '))throw Error('Missing preview notes')
 if(process.argv[2]==='--metadata'){
   if(!process.env.GITHUB_ENV)throw Error('Missing GitHub environment file')
   fs.appendFileSync(process.env.GITHUB_ENV,'PANE_VERSION='+label+'\nPANE_TAG='+tag+'\n')
   return
 }
 if(process.platform!=='win32'||process.arch!=='x64'||!process.env.npm_execpath||!process.argv[2])throw Error('Use npm run portable -- <new-directory> on Windows x64')
 const out=path.resolve(process.argv[2])
 const app=stage(out,path.dirname(require('electron')))
 execFileSync(process.execPath,[process.env.npm_execpath,'ci','--omit=dev','--ignore-scripts','--no-bin-links','--no-audit','--no-fund'],{cwd:app,stdio:'inherit'})
 await verify(app)
 // A temporary profile keeps the distribution clean for packaging.
 execFileSync(path.join(out,'Pane-Next.exe'),['--pane-self-test'],{cwd:out,stdio:'inherit',timeout:60000})
 if(fs.existsSync(path.join(out,'PaneData')))throw Error('Unexpected portable profile')
 console.log('Verified '+label+' at '+out)
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1})
module.exports={stage,verify,release,runtime}
