$ErrorActionPreference='Stop'
$root=[IO.DirectoryInfo]::new($env:PANE_GUARD_ROOT)
$dir=[IO.DirectoryInfo]::new($env:PANE_GUARD_DIR)
if($dir.Parent.FullName -ne $root.FullName -or $root.Name -ne 'tmp' -or $root.Parent.Name -ne 'Pane'){exit 2}
for($p=$dir;$null -ne $p;$p=$p.Parent){
 if($p.Attributes -band [IO.FileAttributes]::ReparsePoint){exit 3}
}
$marker=[IO.FileInfo]::new([IO.Path]::Combine($dir.FullName,'.pane-owner'))
if(!$marker.Exists -or ($marker.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $marker.Length -gt 512){exit 4}
$meta=[IO.File]::ReadAllText($marker.FullName)|ConvertFrom-Json
if($meta.schema -ne 'pane-work-1' -or $dir.Name -ne $meta.name){exit 5}
if($env:PANE_GUARD_GC -eq '1'){
 if(Get-Process -Id $meta.pid -ErrorAction SilentlyContinue){exit 6}
 foreach($proc in [Diagnostics.Process]::GetProcesses()){
   try{$exe=$proc.MainModule.FileName}catch{continue}
   if($exe -and $exe.StartsWith($dir.FullName+'\',[StringComparison]::OrdinalIgnoreCase)){exit 7}
 }
}
function Test-PaneWorkspace([IO.DirectoryInfo]$folder){
 foreach($entry in $folder.EnumerateFileSystemInfos()){
   if($entry.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'reparse'}
   if($entry -is [IO.DirectoryInfo]){Test-PaneWorkspace $entry}
   else{
     $lock=[IO.File]::Open($entry.FullName,'Open','Read','None')
     $lock.Dispose()
   }
 }
}
Test-PaneWorkspace $dir
if($dir.Attributes -band [IO.FileAttributes]::ReparsePoint){exit 8}
[IO.Directory]::Delete($dir.FullName,$true)
