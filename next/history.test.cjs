'use strict'
if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process'),{create,eligible}=require('./desktop/history.cjs')
const base=os.tmpdir()
let clock=Date.now(),send,ready,copy,stop=0
const options={base,profile:'test',storage:{isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from(x).reverse(),decryptString:x=>x.reverse().toString()},
 listen:(receive,ok)=>{send=receive;ready=ok;return ()=>stop++},now:()=>clock,copy:s=>copy=s,notify(){}}
let h=create(options)
const run=(op='list',id)=>h.run(op,id)
assert.equal(run().status,'off')
assert(!fs.existsSync(path.join(base,'Pane')))
assert.equal(run('on').status,'starting')
send('stale');ready()
for(const s of ['123456','password: secret','sk-abcdefghijklmnopqrst','x'.repeat(8193)])assert(!eligible(s))
send('123456');send('独立测试');send('独立测试')
assert.equal(run().rows.length,1)
const id=run().rows[0].id
run('star',id);run('copy',id);assert.equal(copy,'独立测试')
send('https://example.org')
run('paused');send('ignored')
assert.equal(stop,1)
assert.equal(run().rows.length,2)
h.close()
h=create(options)
assert.equal(run().status,'paused')
clock+=7*86400000
assert.equal(run().rows.length,1)
assert.equal(run('clear').rows.length,1)
run('on');ready();send('new')
assert.equal(run('delete',run().rows[1].id).rows.length,1)
assert.equal(run('erase').rows.length,0)
run('off');send('ignored')
assert.equal(run().rows.length,0)
h.close()
console.log('PASS opt in, pause, restart, expiry, secrets, favorites, copy and clear')
if(process.platform==='win32'){
 const source=path.join(base,'Station.cs'),exe=path.join(base,'Station.exe')
 fs.writeFileSync(source,`using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
class Station{
 [DllImport("user32",SetLastError=true,CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowStation(string n,uint f,uint a,IntPtr p);
 [DllImport("user32",SetLastError=true)] static extern bool SetProcessWindowStation(IntPtr h);
 [DllImport("user32",SetLastError=true,CharSet=CharSet.Unicode)] static extern IntPtr CreateDesktop(string n,IntPtr d,IntPtr m,uint f,uint a,IntPtr p);
 [DllImport("user32",SetLastError=true)] static extern bool SetThreadDesktop(IntPtr h);
 [STAThread] static int Main(){
   if(!ClipWatch.Blocked("KeePassXC")||!ClipWatch.Blocked("1Password")||ClipWatch.Blocked("notepad"))return 6;
   foreach(string name in new[]{"ExcludeClipboardContentFromMonitorProcessing","CanIncludeInClipboardHistory","CanUploadToCloudClipboard"})
     if(!ClipWatch.ProtectedFormat(s=>s==name))return 7;
   if(Environment.GetEnvironmentVariable("PANE_PRIVATE_STATION_TEST")!="1")return 0;
   var station=CreateWindowStation("Pane"+Guid.NewGuid().ToString("N"),0,0xF037F,IntPtr.Zero);
   if(station==IntPtr.Zero)return 100+Marshal.GetLastWin32Error();
   if(!SetProcessWindowStation(station))return 200+Marshal.GetLastWin32Error();
   var desktop=CreateDesktop("Fixture",IntPtr.Zero,IntPtr.Zero,0,0xF01FF,IntPtr.Zero);
   if(desktop==IntPtr.Zero||!SetThreadDesktop(desktop))return 3;
   return Run();
 }
 static int Run(){
   Clipboard.SetText("synthetic");
   if(ClipWatch.Capture()!="synthetic")return 4;
   foreach(string f in new[]{"ExcludeClipboardContentFromMonitorProcessing","CanIncludeInClipboardHistory","CanUploadToCloudClipboard"}){
     var data=new DataObject();
     data.SetText("private");
     data.SetData(f,new System.IO.MemoryStream(new byte[4]));
     Clipboard.SetDataObject(data);
     if(ClipWatch.Capture()!=null)return 5;
   }
   return 0;
 }
}`)
 const csc=path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
 execFileSync(csc,['/nologo','/main:Station','/out:'+exe,source,path.resolve('desktop/ClipWatch.cs')],{windowsHide:true})
 execFileSync(exe,[],{windowsHide:true,timeout:10000})
 console.log('PASS Windows source and exclusion policy')
 if(process.env.PANE_PRIVATE_STATION_TEST==='1')console.log('PASS private window station')
}
