using System;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

// Open the existing file, refuse redirections and use a single no-replace rename.
// No copy/delete fallback. The directory handles prevent their rename during the operation.
class Relocate {
 [StructLayout(LayoutKind.Sequential)] struct Info {
   public uint attr;
   public TimeParts creation,access,modified;
   public uint volume,high,low,links,indexHigh,indexLow;
 }
 [StructLayout(LayoutKind.Sequential)] struct TimeParts { public uint low,high; }
 [DllImport("kernel32",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern SafeFileHandle CreateFile(string p,uint access,uint share,IntPtr sa,uint disposition,uint flags,IntPtr template);
 [DllImport("kernel32",SetLastError=true)]
 static extern bool GetFileInformationByHandle(SafeFileHandle h,out Info info);
 [DllImport("kernel32",CharSet=CharSet.Unicode)]
 static extern uint GetFinalPathNameByHandle(SafeFileHandle h,StringBuilder output,uint length,uint flags);
 [DllImport("kernel32",SetLastError=true)]
 static extern bool SetFileInformationByHandle(SafeFileHandle h,int kind,byte[] data,uint length);
 static bool Check(SafeFileHandle h,string p,string key,bool dir){
   Info i;
   if(h.IsInvalid||!GetFileInformationByHandle(h,out i)||(i.attr&0x400)!=0||((i.attr&16)!=0)!=dir)return false;
   if(!dir&&(i.links!=1||(i.attr&0x7)!=0))return false;
   var text=new StringBuilder(1024);
   uint n=GetFinalPathNameByHandle(h,text,1024,0);
   if(n==0||n>=1024||!String.Equals(text.ToString(),@"\\?\"+p,StringComparison.OrdinalIgnoreCase))return false;
   ulong id=((ulong)i.indexHigh<<32)|i.indexLow;
   if(key!=i.volume+"/"+id)return false;
   if(dir)return true;
   ulong size=((ulong)i.high<<32)|i.low;
   long ticks=(long)(((ulong)i.modified.high<<32)|i.modified.low);
   return size.ToString()==Get("SIZE")&&((ticks-116444736000000000L)*100).ToString()==Get("MTIME");
 }
 static string Get(string k){return Environment.GetEnvironmentVariable("PANE_MOVE_"+k);}
 static int Main(){
   try{
     string from=Get("FROM"),to=Get("TO");
     var a=System.IO.Path.GetDirectoryName(from);
     var b=System.IO.Path.GetDirectoryName(to);
     if(System.IO.Path.GetFileName(from)!=System.IO.Path.GetFileName(to)||from.Length>248||to.Length>248)return 1;
     using(var src=CreateFile(a,128,3,IntPtr.Zero,3,0x02200000,IntPtr.Zero))
     using(var dst=CreateFile(b,128,3,IntPtr.Zero,3,0x02200000,IntPtr.Zero))
     using(var file=CreateFile(from,0x10080,1,IntPtr.Zero,3,0x00200000,IntPtr.Zero)){
       if(!Check(src,a,Get("SRC"),true)||!Check(dst,b,Get("DST"),true)||!Check(file,from,Get("FILE"),false))return 2;
       byte[] name=Encoding.Unicode.GetBytes(to);
       int offset=2*IntPtr.Size;
       var bytes=new byte[offset+4+name.Length+2];
       Buffer.BlockCopy(BitConverter.GetBytes(name.Length),0,bytes,offset,4);
       Buffer.BlockCopy(name,0,bytes,offset+4,name.Length);
       // FILE_RENAME_INFO, ReplaceIfExists=false, RootDirectory=NULL.
       if(SetFileInformationByHandle(file,3,bytes,(uint)bytes.Length))return 0;
       return 3;
     }
   }catch{return 4;}
 }
}
