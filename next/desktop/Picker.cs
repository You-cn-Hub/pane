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
   bool apps=args.Length>1 && args[1]=="apps";
   dlg.Title=apps?"Pane · 添加应用":"Pane · 添加文件或快捷方式";
   dlg.Filter=apps?"应用与快捷方式 (*.exe, *.lnk)|*.exe;*.lnk":"所有文件 (*.*)|*.*";
   dlg.RestoreDirectory=true;
   var owner=new Picker{Handle=new IntPtr(long.Parse(args[0]))};
   if(dlg.ShowDialog(owner)!=DialogResult.OK)return;
   var bytes=Encoding.UTF8.GetBytes(String.Join("\n",dlg.FileNames));
   Console.OpenStandardOutput().Write(bytes,0,bytes.Length);
  }
 }
}