using System;
using System.Diagnostics;
using System.Text;
using System.Runtime.InteropServices;
class Focus {
 delegate bool Callback(IntPtr h, IntPtr data);
 [DllImport("user32.dll")] static extern bool EnumWindows(Callback cb,IntPtr data);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int cmd);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder title,int max);
 [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h,int attr,out int value,int size);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool PostMessage(IntPtr h,uint msg,IntPtr w,IntPtr l);
 static string Stamp(string title){
   using(var hash=System.Security.Cryptography.SHA256.Create()){
     return Convert.ToBase64String(hash.ComputeHash(Encoding.UTF8.GetBytes(title)));
   }
 }
 static int Main(string[] args){
   if(args.Length<1||args.Length>3)return 2;
   string action=args.Length==3?args[2]:"focus";
   if(action!="focus"&&action!="minimize"&&action!="close")return 2;
   bool listing=args.Length==1,found=false;
   bool ok=EnumWindows(delegate(IntPtr h,IntPtr data){
     int pid,cloaked;
     if(!IsWindowVisible(h)|| (DwmGetWindowAttribute(h,14,out cloaked,4)==0 && cloaked!=0))return true;
     GetWindowThreadProcessId(h,out pid);
     string key=h.ToInt64()+"-"+pid;
     if(!listing && !args[1].StartsWith(key+"-",StringComparison.Ordinal))return true;
     var title=new StringBuilder(512);
     if(GetWindowText(h,title,512)==0)return true;
     try{
       using(var p=Process.GetProcessById(pid)){
         if(!String.Equals(p.MainModule.FileName,args[0],StringComparison.OrdinalIgnoreCase))return true;
         key+="-"+p.StartTime.ToUniversalTime().Ticks+"-"+Stamp(title.ToString());
       }
     }catch(Exception){return true;}
     if(listing) Console.WriteLine(key+" "+Convert.ToBase64String(Encoding.UTF8.GetBytes(title.ToString())));
     else if(key==args[1]){
       if(action=="close")found=PostMessage(h,0x0010,IntPtr.Zero,IntPtr.Zero);
       else if(action=="minimize")found=IsIconic(h)||ShowWindowAsync(h,6);
       else{
         if(IsIconic(h))ShowWindowAsync(h,9);
         found=SetForegroundWindow(h)||GetForegroundWindow()==h;
       }
     }
     return true;
   },IntPtr.Zero);
   return ok&&(listing||found)?0:1;
 }
}
