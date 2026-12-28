using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
public class IconReader {
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]
 static extern uint PrivateExtractIconsW(string path,int index,int width,int height,out IntPtr handle,IntPtr ids,uint count,uint flags);
 [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);
 public static Bitmap Read(string path,int index){
   IntPtr h;
   if(PrivateExtractIconsW(path,index,64,64,out h,IntPtr.Zero,1,0)!=1||h==IntPtr.Zero)return null;
   try{using(Icon icon=Icon.FromHandle(h))return icon.ToBitmap();}
   finally{DestroyIcon(h);}
 }
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 struct FileInfo {
   public IntPtr icon;
   public int index;
   public uint attributes;
   [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)] public string display;
   [MarshalAs(UnmanagedType.ByValTStr,SizeConst=80)] public string type;
 }
 [StructLayout(LayoutKind.Sequential)]
 struct ExecuteInfo {
   public int size;
   public uint mask;
   public IntPtr window,verb,file,parameters,directory;
   public int show;
   public IntPtr instance,pidl,className,classKey;
   public uint hotKey;
   public IntPtr icon,process;
 }
 [DllImport("shell32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
 static extern int SHParseDisplayName(string name,IntPtr context,out IntPtr pidl,uint flags,out uint attrs);
 [DllImport("shell32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
 static extern IntPtr SHGetFileInfoW(IntPtr pidl,uint attrs,out FileInfo info,uint size,uint flags);
 [DllImport("shell32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
 static extern bool ShellExecuteExW(ref ExecuteInfo info);
 static IntPtr Item(string name){
   if(name!="shell:MyComputerFolder"&&name!="shell:RecycleBinFolder"&&
      !System.Text.RegularExpressions.Regex.IsMatch(name,@"\Ashell:AppsFolder\\[A-Za-z0-9.-]{3,50}_[A-Za-z0-9]{13}![A-Za-z0-9][A-Za-z0-9.-]{0,63}\z"))return IntPtr.Zero;
   IntPtr pidl;
   uint attrs;
   return SHParseDisplayName(name,IntPtr.Zero,out pidl,0,out attrs)<0?IntPtr.Zero:pidl;
 }
 static bool OpenItem(string name){
   IntPtr pidl=Item(name);
   if(pidl==IntPtr.Zero)return false;
   try{
     ExecuteInfo info=new ExecuteInfo();
     info.size=Marshal.SizeOf(typeof(ExecuteInfo));
     // Namespace folders need their default shell verb. Plain IDLIST can return ERROR_INVALID_PARAMETER.
     const uint invokeIdList=0x0000000c, noAsync=0x00000100, noUI=0x00000400;
     info.mask=invokeIdList|noAsync|noUI;
     info.show=1;
     info.pidl=pidl;
     return ShellExecuteExW(ref info);
   }finally{Marshal.FreeCoTaskMem(pidl);}
 }
 static Bitmap ItemIcon(string name){
   IntPtr pidl=Item(name);
   if(pidl==IntPtr.Zero)return null;
   try{
     FileInfo info;
     if(SHGetFileInfoW(pidl,0,out info,(uint)Marshal.SizeOf(typeof(FileInfo)),0x100|0x8)==IntPtr.Zero||info.icon==IntPtr.Zero)return null;
     try{using(Icon icon=Icon.FromHandle(info.icon))return icon.ToBitmap();}
     finally{DestroyIcon(info.icon);}
   }finally{Marshal.FreeCoTaskMem(pidl);}
 }
 [STAThread]
 static int Main(string[] args){
   if(args.Length==2&&args[0]=="--open-item")return OpenItem(args[1])?0:1;
   if(args.Length==0){
     var input=new System.IO.StreamReader(Console.OpenStandardInput(),System.Text.Encoding.ASCII);
     var output=new System.IO.StreamWriter(Console.OpenStandardOutput(),System.Text.Encoding.ASCII);
     output.AutoFlush=true;
     string line;
     while((line=input.ReadLine())!=null){
       string result="";
       try{
         string[] pair=line.Split(':');
         string path=System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(pair[1]));
         using(Bitmap b=path.StartsWith("shell:",StringComparison.Ordinal)?ItemIcon(path):Read(path,int.Parse(pair[0])))
         using(var ms=new System.IO.MemoryStream()){
           if(b!=null){b.Save(ms,ImageFormat.Png);result=Convert.ToBase64String(ms.ToArray());}
         }
       }catch{}
       output.WriteLine(result);
     }
     return 0;
   }
   try{using(Bitmap b=Read(args[0],int.Parse(args[1]))){
     if(b==null)return 1;
     using(var ms=new System.IO.MemoryStream()){
       b.Save(ms,ImageFormat.Png);
       ms.WriteTo(Console.OpenStandardOutput());
     }
     return 0;
   }}catch{return 2;}
 }
}