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
 static readonly string[] excluded=(Environment.GetEnvironmentVariable("PANE_CLIP_EXCLUDED")??"").Split(';');
 uint last;
 internal static bool Blocked(string name){
   if(String.IsNullOrWhiteSpace(name))return true;
   foreach(string item in excluded)if(String.Equals(name,item,StringComparison.OrdinalIgnoreCase))return true;
   foreach(string item in sensitive)if(name.ToLowerInvariant().Contains(item))return true;
   return false;
 }
 internal static bool ProtectedFormat(Func<string,bool> present){
   foreach(string flag in flags)if(present(flag))return true;
   return false;
 }
 static bool Present(string name){
   uint format=RegisterClipboardFormat(name);
   return format==0||IsClipboardFormatAvailable(format);
 }

 [DllImport("shell32",CharSet=CharSet.Unicode)] static extern uint DragQueryFile(IntPtr h,uint index,StringBuilder path,uint size);
 internal static string Files(IntPtr handle){
   if(handle==IntPtr.Zero)return null;
   uint count=DragQueryFile(handle,0xffffffff,null,0);
   if(count==0||count>32)return null;
   var names=new StringBuilder();
   for(uint i=0;i<count;i++){
     uint len=DragQueryFile(handle,i,null,0);
     if(len<4||len>1024||names.Length+len+2>8192)return null;
     var name=new StringBuilder((int)len+1);
     if(DragQueryFile(handle,i,name,len+1)!=len)return null;
     string s=name.ToString();
     if(!System.Text.RegularExpressions.Regex.IsMatch(s,@"^[A-Za-z]:\\[^\x00-\x1f:]+$"))return null;
     if(i>0)names.Append("\r\n");
     names.Append(s);
   }
   return "\0files:"+names;
 }
 // Only snapshot simple, bounded, uncompressed RGB. Do not parse embedded streams.
 internal static string ImageData(IntPtr p,long size){
   if(p==IntPtr.Zero||size<40||Marshal.ReadInt32(p)!=40)return null;
   int w=Marshal.ReadInt32(p,4),height=Marshal.ReadInt32(p,8),bits=Marshal.ReadInt16(p,14);
   if(w<1||w>4096||height==0||height< -4096||height>4096||
     (bits!=24&&bits!=32)||Marshal.ReadInt16(p,12)!=1||Marshal.ReadInt32(p,16)!=0||Marshal.ReadInt32(p,32)!=0)return null;
   int h=Math.Abs(height),stride=((w*bits+31)/32)*4;
   if(w*h>2400000||size<40+(long)stride*h)return null;
   using(var bmp=new System.Drawing.Bitmap(w,h,System.Drawing.Imaging.PixelFormat.Format24bppRgb)){
     var data=bmp.LockBits(new System.Drawing.Rectangle(0,0,w,h),System.Drawing.Imaging.ImageLockMode.WriteOnly,bmp.PixelFormat);
     try{
       byte[] line=new byte[stride];
       for(int y=0;y<h;y++){
         Marshal.Copy(IntPtr.Add(p,40+stride*(height>0?h-1-y:y)),line,0,stride);
         if(bits==32)for(int x=0;x<w;x++)for(int k=0;k<3;k++)line[x*3+k]=line[x*4+k];
         Marshal.Copy(line,0,IntPtr.Add(data.Scan0,y*data.Stride),w*3);
       }
     }finally{bmp.UnlockBits(data);}
     using(var output=new System.IO.MemoryStream()){
       bmp.Save(output,System.Drawing.Imaging.ImageFormat.Png);
       return output.Length>524288?null:"\0image:"+Convert.ToBase64String(output.ToArray());
     }
   }
 }
 internal static string Capture(){
   if(!OpenClipboard(IntPtr.Zero))return null;
   try {
     int pid;
     if(GetWindowThreadProcessId(GetClipboardOwner(),out pid)==0||pid<=0)return null;
     using(var p=Process.GetProcessById(pid))if(Blocked(p.ProcessName))return null;
     if(ProtectedFormat(Present))return null;
     if(IsClipboardFormatAvailable(15))return Files(GetClipboardData(15));
     if(!IsClipboardFormatAvailable(13)){
       if(!IsClipboardFormatAvailable(8))return null;
       var image=GetClipboardData(8);
       if(image==IntPtr.Zero)return null;
       var pixels=GlobalLock(image);
       if(pixels==IntPtr.Zero)return null;
       try{return ImageData(pixels,(long)GlobalSize(image).ToUInt64());}
       finally{GlobalUnlock(image);}
     }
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
