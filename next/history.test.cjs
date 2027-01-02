'use strict'
if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process'),{create,eligible}=require('./desktop/history.cjs')
const base=os.tmpdir()
let blocked
let clock=Date.now(),send,ready,copy,stop=0
const options={base,profile:'test',storage:{isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from(x).reverse(),decryptString:x=>x.reverse().toString()},
 listen:(receive,ok,fail,names)=>{blocked=names;send=receive;ready=ok;return ()=>stop++},now:()=>clock,copy:s=>copy=s,notify(){}}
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
assert.deepEqual(run('star',id),{confirmDrop:id})
assert(run().rows[0].star)
clock--
assert.throws(()=>run('dropExpired',id))
clock++
console.log('PASS expired unstar requires confirmation and rechecks age')
run('on');ready();send('new')
assert.equal(run('delete',run().rows[1].id).rows.length,1)
assert.equal(run('erase').rows.length,0)
run('off');send('ignored')
assert.equal(run().rows.length,0)
h.close()
console.log('PASS opt in, pause, restart, expiry, secrets, favorites, copy and clear')
h=create(options)
run('on');ready()
send('\0files:\\\\server\\private')
assert.equal(run().rows.length,0)
send('\0files:C:\\one.txt\r\nD:\\two.txt')
const files=run().rows[0]
assert.equal(files.kind,'files')
run('copy',files.id)
assert.equal(copy,'C:\\one.txt\r\nD:\\two.txt')
send('\0image:iVBORw0KGgo'+'A'.repeat(700000))
assert.equal(run().rows.length,1)
for(let i=0;i<18;i++){
 send('\0image:iVBORw0KGgo'+i)
 if(!i)run('star',run().rows[0].id)
}
assert.equal(run().rows.filter(r=>r.kind==='image').length,16)
assert(!JSON.stringify(run().rows).includes('iVBOR'))
assert.equal(run('previewImage',run().rows[0].id).text,'iVBORw0KGgo0')
assert.throws(()=>run('previewImage',files.id))
console.log('PASS SQLite image list omits all payloads, explicit read binds kind and ID')
assert.equal(run('clear').rows.length,1)
run('erase');run('off');h.close()
console.log('PASS path-only references, image retention cap and favorite protection')
h=create(options)
assert.equal(run('exclude','Chrome.EXE;chrome,msedge.exe\n测试程序.exe').status,'off')
assert.deepEqual(run().excluded,['chrome','msedge','测试程序'])
assert.throws(()=>run('exclude','C:/x.exe'))
assert.throws(()=>run('exclude','*.exe'))
assert.throws(()=>run('exclude',Array.from({length:33},(_,i)=>'app'+i).join(';')))
h.close();h=create(options)
run('on');ready()
assert.deepEqual(blocked,['chrome','msedge','测试程序'])
const prior=send
run('exclude','another.exe');ready()
prior('stale data')
assert.equal(run().rows.length,0)
assert.deepEqual(blocked,['another'])
run('paused');run('exclude','')
assert.equal(run().status,'paused')
assert.deepEqual(run().excluded,[])
run('off');h.close()
console.log('PASS encrypted exclusion preferences, reload, reject paths, restart monitor and ignore old events')
{
 const fixture={...options,profile:'rollback',storage:{...options.storage,encryptString:value=>{
   if(value.endsWith('FAIL'))throw Error('injected')
   return options.storage.encryptString(value)
 }}}
 h=create(fixture);run('on');ready()
 for(let i=0;i<16;i++)send('\0image:iVBORw0KGgo'+i)
 const before=run().rows
 send('\0image:iVBORw0KGgoFAIL')
 assert.equal(run().status,'error')
 assert.equal(run().rows.length,16)
 h.close()
 h=create(fixture)
 assert.deepEqual(run().rows,before)
 const file=path.join(base,'Pane','History',require('node:crypto').createHash('sha256').update(fixture.profile).digest('hex')+'.db')
 const db=new (require('node:sqlite').DatabaseSync)(file)
 db.exec("CREATE TRIGGER reject_new BEFORE INSERT ON clips BEGIN SELECT RAISE(ABORT,'test'); END")
 db.close()
 ready();send('\0image:iVBORw0KGgoTEST')
 assert.equal(run().status,'error')
 assert.deepEqual(run().rows,before)
 h.close()
 console.log('PASS image eviction and capture fail together, restart retains 16 originals')
}
if(process.platform==='win32'){
 const source=path.join(base,'Station.cs'),exe=path.join(base,'Station.exe')
 fs.writeFileSync(source,`using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
class Station{
 [DllImport("kernel32")] static extern IntPtr GlobalAlloc(uint flags,UIntPtr bytes);
 [DllImport("kernel32")] static extern IntPtr GlobalFree(IntPtr ptr);
 static int Formats(){
   IntPtr p=GlobalAlloc(0x40,new UIntPtr(256));
   if(p==IntPtr.Zero)return 8;
   try{
     Marshal.WriteInt32(p,20);
     Marshal.WriteInt32(p,16,1);
     byte[] paths=System.Text.Encoding.Unicode.GetBytes("C:\\\\one.txt\\0D:\\\\two.txt\\0\\0");
     Marshal.Copy(paths,0,IntPtr.Add(p,20),paths.Length);
     if(ClipWatch.Files(p)!="\\0files:C:\\\\one.txt\\r\\nD:\\\\two.txt")return 9;
     byte[] dib=new byte[48];
     dib[0]=40;dib[4]=2;dib[8]=1;dib[12]=1;dib[14]=32;dib[42]=255;dib[44]=255;
     Marshal.Copy(dib,0,p,48);
     if(ClipWatch.ImageData(p,47)!=null)return 10;
     string img=ClipWatch.ImageData(p,48);
     if(img==null||!img.StartsWith("\\0image:"))return 11;
     using(var stream=new System.IO.MemoryStream(Convert.FromBase64String(img.Substring(7))))
     using(var b=new System.Drawing.Bitmap(stream)){
       if(b.Width!=2||b.Height!=1||b.GetPixel(0,0).R!=255||b.GetPixel(1,0).B!=255)return 12;
     }
     Marshal.WriteInt32(p,4,2147483647);
     if(ClipWatch.ImageData(p,48)!=null)return 13;
   }finally{GlobalFree(p);}
   return 0;
 }

 [DllImport("user32",SetLastError=true,CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowStation(string n,uint f,uint a,IntPtr p);
 [DllImport("user32",SetLastError=true)] static extern bool SetProcessWindowStation(IntPtr h);
 [DllImport("user32",SetLastError=true,CharSet=CharSet.Unicode)] static extern IntPtr CreateDesktop(string n,IntPtr d,IntPtr m,uint f,uint a,IntPtr p);
 [DllImport("user32",SetLastError=true)] static extern bool SetThreadDesktop(IntPtr h);
 [STAThread] static int Main(){
   int result=Formats();if(result!=0)return result;
   if(!ClipWatch.Blocked("ChRoMe")||ClipWatch.Blocked("chromedriver")||!ClipWatch.Blocked("KeePassXC")||!ClipWatch.Blocked("1Password")||ClipWatch.Blocked("notepad"))return 6;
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
 execFileSync(exe,[],{windowsHide:true,timeout:10000,env:{...process.env,PANE_CLIP_EXCLUDED:'chrome;msedge'}})
 console.log('PASS Windows DROPFILES, RGB, truncated DIB, source and exclusion policy')
 if(process.env.PANE_PRIVATE_STATION_TEST==='1')console.log('PASS private window station')
}
