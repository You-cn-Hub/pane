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
 [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,uint cmd);
 [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h,int index);
 [DllImport("kernel32.dll")] static extern bool IsProcessCritical(IntPtr process,out bool critical);
 [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
 static bool Safe(Process p,string exe){
   bool critical;
   string file=System.IO.Path.GetFileName(exe);
   return p.SessionId!=0 && p.SessionId==Process.GetCurrentProcess().SessionId &&
     !exe.StartsWith(Environment.GetFolderPath(Environment.SpecialFolder.Windows)+@"\",StringComparison.OrdinalIgnoreCase) &&
     !System.Text.RegularExpressions.Regex.IsMatch(file,@"^(pane.*|electron|focus|picker|iconreader|explorer|sihost|dwm|winlogon|taskmgr|svchost|conhost|csrss|lsass|services|system|runtimebroker)\.exe$",System.Text.RegularExpressions.RegexOptions.IgnoreCase) &&
     IsProcessCritical(p.Handle,out critical) && !critical;
 }
 static string Stamp(string title){
   using(var hash=System.Security.Cryptography.SHA256.Create()){
     return Convert.ToBase64String(hash.ComputeHash(Encoding.UTF8.GetBytes(title)));
   }
 }
 static int Main(string[] args){
   if(args.Length<1||args.Length>3)return 2;
   string action=args.Length==3?args[2]:"focus";
   bool scan=action=="scan";
   if(!scan&&action!="toggle"&&action!="end"&&action!="focus"&&action!="minimize"&&action!="close")return 2;
   bool listing=args.Length==1||scan,found=false;
   int count=0;
   bool ok=EnumWindows(delegate(IntPtr h,IntPtr data){
     int pid,cloaked;
     bool visible=IsWindowVisible(h);
     if(!visible&&(!(scan||action=="toggle"||action=="end"||action=="focus")||args.Length==1||
       GetWindow(h,4)!=IntPtr.Zero||(GetWindowLong(h,-20)&128)!=0||(GetWindowLong(h,-16)&0xC80000)!=0xC80000))return true;
     if((DwmGetWindowAttribute(h,14,out cloaked,4)==0 && cloaked!=0))return true;
     GetWindowThreadProcessId(h,out pid);
     string key=h.ToInt64()+"-"+pid;
     if(!listing && !args[1].StartsWith(key+"-",StringComparison.Ordinal))return true;
     var title=new StringBuilder(512);
     if(GetWindowText(h,title,512)==0)return true;
     try{
       using(var p=Process.GetProcessById(pid)){
         if(!String.Equals(p.MainModule.FileName,args[0],StringComparison.OrdinalIgnoreCase))return true;
         key+="-"+p.StartTime.ToUniversalTime().Ticks+"-"+Stamp(title.ToString());
         if(action=="end"&&key==args[1]){
           int owner;
           if(!Safe(p,args[0])||GetWindowThreadProcessId(h,out owner)==0||owner!=pid)return true;
           found=TerminateProcess(p.Handle,1)&&p.WaitForExit(1200);
           return true;
         }
         if(scan){
           count++;
           bool safe=false;
           try{safe=Safe(p,args[0]);}catch(Exception){}
           Console.WriteLine(key+" "+Convert.ToBase64String(Encoding.UTF8.GetBytes(title.ToString()))+" "+(visible?"visible":"hidden")+" "+(safe?"safe":"blocked"));
           return true;
         }
       }
     }catch(Exception){return true;}
     if(listing) Console.WriteLine(key+" "+Convert.ToBase64String(Encoding.UTF8.GetBytes(title.ToString())));
     else if(key==args[1]){
       if(action=="close")found=PostMessage(h,0x0010,IntPtr.Zero,IntPtr.Zero);
       else if(action=="toggle"&&visible&&!IsIconic(h))found=PostMessage(h,0x0112,new IntPtr(0xF020),IntPtr.Zero);
       else if(action=="minimize")found=IsIconic(h)||ShowWindowAsync(h,6);
       else{
         if(!visible||IsIconic(h))ShowWindowAsync(h,9);
         found=SetForegroundWindow(h)||GetForegroundWindow()==h;
       }
     }
     return true;
   },IntPtr.Zero);
   if(scan&&count==0){
     foreach(Process p in Process.GetProcessesByName(System.IO.Path.GetFileNameWithoutExtension(args[0]))){
       using(p){
         try{
           if(p.SessionId==Process.GetCurrentProcess().SessionId&&String.Equals(p.MainModule.FileName,args[0],StringComparison.OrdinalIgnoreCase)){
             Console.WriteLine("running");break;
           }
         }catch(Exception){return 3;}
       }
     }
   }
   return ok&&(listing||found)?0:1;
 }
}
