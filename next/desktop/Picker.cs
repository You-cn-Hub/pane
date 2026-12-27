using System;
using System.Windows.Forms;
using System.Text;
class Picker : IWin32Window {
 public IntPtr Handle {get; private set;}
 [STAThread] static void Main(string[] args){
  Application.EnableVisualStyles();
  using(var dlg=new OpenFileDialog()){
   dlg.Multiselect=true;
   dlg.DereferenceLinks=false;
   dlg.Title="Pane · 添加文件或快捷方式";
   dlg.Filter="所有文件 (*.*)|*.*";
   dlg.RestoreDirectory=true;
   var owner=new Picker{Handle=new IntPtr(long.Parse(args[0]))};
   if(dlg.ShowDialog(owner)!=DialogResult.OK)return;
   var bytes=Encoding.UTF8.GetBytes(String.Join("\n",dlg.FileNames));
   Console.OpenStandardOutput().Write(bytes,0,bytes.Length);
  }
 }
}