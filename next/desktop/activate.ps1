$ErrorActionPreference='Stop'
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
 Copy-PaneProfile $env:PANE_OLD_DATA $temp
 [IO.Directory]::Move($temp,$data)
 $start=[Diagnostics.ProcessStartInfo]::new($exe)
 $start.WorkingDirectory=$dir
 $start.UseShellExecute=$false
 $proc=[Diagnostics.Process]::Start($start)
 if($proc.WaitForExit(5500)){throw 'Startup failed'}
 $desktop=[Environment]::GetFolderPath('DesktopDirectory')
 $link=Join-Path $desktop ('Pane '+[IO.Path]::GetFileName($dir)+'.lnk')
 if(!(Test-Path -LiteralPath $link)){
   $s=(New-Object -ComObject WScript.Shell).CreateShortcut($link)
   $s.TargetPath=$exe
   $s.WorkingDirectory=$dir
   $s.Save()
 }
}catch{
 Add-Type -AssemblyName System.Windows.Forms
 [void][Windows.Forms.MessageBox]::Show("切换未完成。请检查磁盘空间和权限，退出新版后可使用原快捷方式回退。原数据仍在 "+$env:PANE_OLD_DATA,'Pane')
 exit 1
}
