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
 [StructLayout(LayoutKind.Sequential)] struct Rect { public int left,top,right,bottom; }
 [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int size; public Rect bounds,work; public int flags; }
 [StructLayout(LayoutKind.Sequential)] struct BarData { public int size; public IntPtr hwnd; public uint callback,edge; public Rect rect; public IntPtr param; }
 [DllImport("shell32.dll")] static extern UIntPtr SHAppBarMessage(uint msg,ref BarData data);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect rect);
 [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h,uint flags);
 [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor,ref MonitorInfo info);
 [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder name,int max);
 static string FullScreen(int owner){
   IntPtr h=GetForegroundWindow();
   int pid; GetWindowThreadProcessId(h,out pid);
   if(pid==owner||!IsWindowVisible(h)||IsIconic(h))return "";
   var name=new StringBuilder(128);
   GetClassName(h,name,128);
   switch(name.ToString()){
     case "Progman": case "WorkerW": case "Shell_TrayWnd": case "Shell_SecondaryTrayWnd": return "";
   }
   Rect r;
   var m=new MonitorInfo{size=Marshal.SizeOf(typeof(MonitorInfo))};
   if(!GetWindowRect(h,out r)||!GetMonitorInfo(MonitorFromWindow(h,0),ref m))return "";
   Rect b=m.bounds;
   // A maximized framed window can extend past the screen with a hidden taskbar.
   if((GetWindowLong(h,-16)&0xc00000)==0xc00000 &&
      (r.left<b.left||r.top<b.top||r.right>b.right||r.bottom>b.bottom))return "";
   if(r.left>b.left||r.top>b.top||r.right<b.right||r.bottom<b.bottom)return "";
   return " "+(b.left+(b.right-b.left)/2)+" "+(b.top+(b.bottom-b.top)/2);
 }
 [StructLayout(LayoutKind.Sequential)] struct Point { public int x,y; }
 [DllImport("user32.dll")] static extern short GetAsyncKeyState(int button);
 [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
 [DllImport("user32.dll")] static extern bool GetCursorPos(out Point point);
 [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
 [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint id,ref ThreadInfo info);
 [StructLayout(LayoutKind.Sequential)] struct ThreadInfo {
   public int size,flags;
   public IntPtr active,focus,capture,menu,move,caret;
   public Rect rect;
 }
 static volatile bool shakeEnabled;
 internal class Shake {
   bool fired;
   int extreme,direction,legs,step;
   long start;
   public void Reset(){direction=legs=0;fired=false;}
   public bool Sample(long ms,int x,int threshold){
     if(fired)return false;
     if(legs==0||ms-start>1250){
       start=ms;extreme=x;step=threshold;direction=0;legs=1;
       return false;
     }
     int delta=x-extreme;
     if(direction*delta>0){extreme=x;return false;}
     if(Math.Abs(delta)<step)return false;
     direction=Math.Sign(delta);extreme=x;
     if(++legs>=5){fired=true;return true;}
     return false;
   }
 }
 class Drag {
   readonly Shake shape=new Shake();
   bool held;
   IntPtr origin;
   int step;
   public void Clear(){held=false;shape.Reset();}
   public bool Poll(long time){
     if((GetAsyncKeyState(GetSystemMetrics(23)==0?1:2)&0x8000)==0){Clear();return false;}
     IntPtr h=GetForegroundWindow();
     if(!held){
       held=true;origin=IntPtr.Zero;
       var name=new StringBuilder(128);
       GetClassName(h,name,128);
       switch(name.ToString()){
         case "CabinetWClass":case "ExploreWClass":case "Progman":case "WorkerW":break;
         default:return false;
       }
       int pid;GetWindowThreadProcessId(h,out pid);
       using(var process=Process.GetProcessById(pid))
         if(!process.ProcessName.Equals("explorer",StringComparison.OrdinalIgnoreCase))return false;
       step=(int)Math.Max(48,GetDpiForWindow(h)/2);
       origin=h;
     }
     if(h!=origin||h==IntPtr.Zero){origin=IntPtr.Zero;return false;}
     var gui=new ThreadInfo{size=Marshal.SizeOf(typeof(ThreadInfo))};
     if(!GetGUIThreadInfo(0,ref gui)||(gui.flags&30)!=0){origin=IntPtr.Zero;return false;}
     Point p;
     return GetCursorPos(out p)&&shape.Sample(time,p.x,step);
   }
 }
 static int Watch(int owner){
   SetProcessDPIAware();
   using(var parent=Process.GetProcessById(owner)){
     string last=null;
     var data=new BarData{size=Marshal.SizeOf(typeof(BarData))};
     uint hide=0;int tick=0;
     var drag=new Drag();
     var clock=Stopwatch.StartNew();
     long update=0;
     new System.Threading.Thread(delegate(){
       try{
         string line;
         while((line=Console.ReadLine())!=null){
           shakeEnabled=line=="shake-on";
           Console.WriteLine(shakeEnabled?"shake-on":"shake-off");
           Console.Out.Flush();
         }
       }catch{}
       shakeEnabled=false;
     }){IsBackground=true}.Start();
     do{
       long now=clock.ElapsedMilliseconds;
       if(now>=update){
       update=now+160;
       if(tick++%8==0)hide=(uint)(SHAppBarMessage(4,ref data).ToUInt64()&1);
       string next=hide+FullScreen(owner);
       if(next!=last){Console.WriteLine(next);Console.Out.Flush();last=next;}
       }
       try{
         if(!shakeEnabled)drag.Clear();
         else if(drag.Poll(now)&&FullScreen(owner)==""){Console.WriteLine("shake");Console.Out.Flush();}
       }catch{drag.Clear();}
     }while(!parent.WaitForExit(shakeEnabled?40:160));
   }
   return 0;
 }
 static int Main(string[] args){
   if(args.Length==2&&args[0]=="--display-watch"){
     try{return Watch(Int32.Parse(args[1]));}catch{return 1;}
   }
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
