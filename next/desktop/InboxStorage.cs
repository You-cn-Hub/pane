using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

// The portable profile changes between releases. Scope secrets to the Windows user.
class InboxStorage {
 static int Main(string[] args){
   if(args.Length!=1 || (args[0]!="save" && args[0]!="load"))return 2;
   try{
     byte[] entropy=Encoding.UTF8.GetBytes("PaneNext.Inbox.v1");
     using(var input=new MemoryStream()){
       Console.OpenStandardInput().CopyTo(input);
       var bytes=input.ToArray();
       var result=args[0]=="save"
         ?ProtectedData.Protect(bytes,entropy,DataProtectionScope.CurrentUser)
         :ProtectedData.Unprotect(bytes,entropy,DataProtectionScope.CurrentUser);
       Console.OpenStandardOutput().Write(result,0,result.Length);
     }
     return 0;
   }catch(Exception){return 1;}
 }
}
