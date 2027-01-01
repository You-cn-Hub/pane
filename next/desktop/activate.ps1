param([string]$ShortcutDirectory=[Environment]::GetFolderPath('DesktopDirectory'),[switch]$IsolatedCheck)
$ErrorActionPreference='Stop'
function Test-ProfileTree([IO.DirectoryInfo]$folder){
 if($folder.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unsafe profile'}
 foreach($entry in $folder.EnumerateFileSystemInfos()){
   if($entry.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unsafe profile entry'}
   if($entry -is [IO.DirectoryInfo]){Test-ProfileTree $entry}
 }
}
function Copy-PaneProfile([string]$source,[string]$dest){
 $folder=[IO.DirectoryInfo]::new($source)
 if(($folder.Attributes -band [IO.FileAttributes]::ReparsePoint) -or [IO.Directory]::Exists($dest)){throw 'Unsafe profile path'}
 [void][IO.Directory]::CreateDirectory($dest)
 foreach($item in $folder.GetFileSystemInfos()){
   if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unsafe profile entry'}
   $next=[IO.Path]::Combine($dest,$item.Name)
   if($item -is [IO.DirectoryInfo]){Copy-PaneProfile $item.FullName $next}
   else{[IO.File]::Copy($item.FullName,$next,$false)}
 }
}
try{
 $old=Get-Process -Id ([int]$env:PANE_PARENT_ID) -ErrorAction SilentlyContinue
 if($old -and !$old.WaitForExit(60000)){throw 'Old process still active'}
 $dir=$env:PANE_NEW_DIR
 $exe=Join-Path $dir 'Pane-Next.exe'
 $data=Join-Path $dir 'PaneData'
 if(!(Test-Path -LiteralPath $exe -PathType Leaf) -or (Test-Path -LiteralPath $data)){throw 'Unexpected destination'}
 $temp=Join-Path $dir ('_profile-'+[guid]::NewGuid())
 # Reserve a unique sibling for the atomic hand-off, including on another volume.
 [void](New-Item -ItemType Directory -Path $temp -ErrorAction Stop)
 try{
   $copy=Join-Path $temp 'profile'
   Copy-PaneProfile $env:PANE_OLD_DATA $copy
   [IO.Directory]::Move($copy,$data)
 }finally{
   Test-ProfileTree ([IO.DirectoryInfo]::new($temp))
   [IO.Directory]::Delete($temp,$true)
 }
 $start=[Diagnostics.ProcessStartInfo]::new($exe)
 $start.WorkingDirectory=$dir
 $start.UseShellExecute=$false
 if($IsolatedCheck){
   if(!$env:PANE_TEST_LOCALAPPDATA -or $ShortcutDirectory -ne $env:PANE_TEST_LOCALAPPDATA){throw 'Isolation required'}
   $start.Arguments='--remote-debugging-port=0'
 }
 $proc=[Diagnostics.Process]::Start($start)
 if($proc.WaitForExit(5500)){throw 'Startup failed'}
 $desktop=$ShortcutDirectory
 $link=Join-Path $desktop ('Pane '+[IO.Path]::GetFileName($dir)+'.lnk')
 if(!(Test-Path -LiteralPath $link)){
   $s=(New-Object -ComObject WScript.Shell).CreateShortcut($link)
   $s.TargetPath=$exe
   $s.WorkingDirectory=$dir
   $s.Save()
 }
}catch{
 if($IsolatedCheck){exit 1}
 Add-Type -AssemblyName System.Windows.Forms
 [void][Windows.Forms.MessageBox]::Show("切换未完成。请检查磁盘空间和权限，退出新版后可使用原快捷方式回退。原数据仍在 "+$env:PANE_OLD_DATA,'Pane')
 exit 1
}
