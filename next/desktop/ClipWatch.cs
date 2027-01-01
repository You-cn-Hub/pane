using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

class ClipWatch : NativeWindow {
 [DllImport("user32")] static extern bool AddClipboardFormatListener(IntPtr h);
 [DllImport("user32")] static extern bool RemoveClipboardFormatListener(IntPtr h);
 [DllImport("user32")] static extern bool OpenClipboard(IntPtr h);
 [DllImport("user32")] static extern bool CloseClipboard();
 [DllImport("user32")] static extern IntPtr GetClipboardOwner();
 [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
 [DllImport("user32")] static extern bool IsClipboardFormatAvailable(uint f);
 [DllImport("user32",CharSet=CharSet.Unicode)] static extern uint RegisterClipboardFormat(string name);
 [DllImport("user32")] static extern IntPtr GetClipboardData(uint f);
 [DllImport("user32")] static extern uint GetClipboardSequenceNumber();
 [DllImport("kernel32")] static extern UIntPtr GlobalSize(IntPtr h);
 [DllImport("kernel32")] static extern IntPtr GlobalLock(IntPtr h);
 [DllImport("kernel32")] static extern bool GlobalUnlock(IntPtr h);
 static readonly string[] sensitive={"keepass","bitwarden","1password","dashlane","lastpass","roboform","enpass","protonpass","nordpass","keeper","password","authenticator","passbolt","strongbox","pane-next","credentialui","windows.security","lockapp","logonui","mstsc","rdpclip"};
 static readonly string[] flags={"ExcludeClipboardContentFromMonitorProcessing","CanIncludeInClipboardHistory","CanUploadToCloudClipboard","Clipboard Viewer Ignore","Clipboard History Ignore","KeePass2020","ClipboardIgnore","Password Manager"};
 uint last;
 internal static bool Blocked(string name){
   foreach(string item in sensitive)if(name.ToLowerInvariant().Contains(item))return true;
   return String.IsNullOrWhiteSpace(name);
 }
 internal static bool ProtectedFormat(Func<string,bool> present){
   foreach(string flag in flags)if(present(flag))return true;
   return false;
 }
 static bool Present(string name){
   uint format=RegisterClipboardFormat(name);
   return format==0||IsClipboardFormatAvailable(format);
 }
 internal static string Capture(){
   if(!OpenClipboard(IntPtr.Zero))return null;
   try {
     int pid;
     if(GetWindowThreadProcessId(GetClipboardOwner(),out pid)==0||pid<=0)return null;
     using(var p=Process.GetProcessById(pid))if(Blocked(p.ProcessName))return null;
     if(ProtectedFormat(Present))return null;
     if(IsClipboardFormatAvailable(15)||!IsClipboardFormatAvailable(13))return null;
     var h=GetClipboardData(13);
     ulong n=GlobalSize(h).ToUInt64();
     if(h==IntPtr.Zero||n<4||n>32768||n%2!=0)return null;
     var ptr=GlobalLock(h);
     if(ptr==IntPtr.Zero)return null;
     try{
       string s=Marshal.PtrToStringUni(ptr,(int)n/2);
       int end=s.IndexOf('\0');
       if(end<1||end>8192)return null;
       return s.Substring(0,end);
     }finally{GlobalUnlock(h);}
   }catch{return null;}finally{CloseClipboard();}
 }
 protected override void WndProc(ref Message m){
   if(m.Msg==0x31D){
     uint seq=GetClipboardSequenceNumber();
     if(seq!=last){
       last=seq;
       string s=Capture();
       if(s!=null&&GetClipboardSequenceNumber()==seq)Console.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(s)));
     }
   }
   base.WndProc(ref m);
 }
 [STAThread] static int Main(){
   var w=new ClipWatch();
   w.CreateHandle(new CreateParams{Parent=new IntPtr(-3)});
   if(!AddClipboardFormatListener(w.Handle))return 1;
   w.last=GetClipboardSequenceNumber();
   new Thread(()=>{Console.ReadLine();Environment.Exit(0);}){IsBackground=true}.Start();
   Console.WriteLine("READY");
   try{Application.Run();}finally{RemoveClipboardFormatListener(w.Handle);w.DestroyHandle();}
   return 0;
 }
}
