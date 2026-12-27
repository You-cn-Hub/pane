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
 static int Main(string[] args){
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
         using(Bitmap b=Read(path,int.Parse(pair[0])))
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