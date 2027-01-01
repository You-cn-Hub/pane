$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root=$env:PANE_STAGE
if(Test-Path -LiteralPath $root){throw 'exists'}
[void](New-Item -ItemType Directory -Path $root)
try{
$stream=[IO.File]::OpenRead($env:PANE_ARCHIVE)
try{
 $sha=[Security.Cryptography.SHA256]::Create()
 if([BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','') -ne $env:PANE_HASH){throw 'hash'}
 $stream.Position=0
 $archive=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Read)
 if($archive.Entries.Count -gt 30000){throw 'count'}
 $size=0L
 foreach($entry in $archive.Entries){
   $name=$entry.FullName.Replace('\','/')
   $size+=$entry.Length
   if($size -gt 1200MB -or ($entry.ExternalAttributes -band 1024) -or (($entry.ExternalAttributes -shr 16) -band 61440) -eq 40960){throw 'entry'}
   foreach($part in $name.TrimEnd('/').Split('/')){
     if(!$part -or $part -match '[<>:"|?*\x00-\x1f]|[ .]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)|^PaneData$'){throw 'name'}
   }
   $dest=[IO.Path]::GetFullPath([IO.Path]::Combine($root,$name))
   if(!$dest.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'outside'}
   if($name.EndsWith('/')){continue}
   [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
   [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$dest,$false)
 }
}finally{if($archive){$archive.Dispose()};if($stream){$stream.Dispose()}}
}catch{
 # The directory was exclusively created above. Never traverse a redirect on rollback.
 function Test-ExtractTree([IO.DirectoryInfo]$d){
  if($d.Attributes -band [IO.FileAttributes]::ReparsePoint){throw "redirect"}
  foreach($f in $d.EnumerateFileSystemInfos()){
   if($f.Attributes -band [IO.FileAttributes]::ReparsePoint){throw "redirect"}
   if($f -is [IO.DirectoryInfo]){Test-ExtractTree $f}
  }
 }
 Test-ExtractTree ([IO.DirectoryInfo]::new($root))
 [IO.Directory]::Delete($root,$true)
 throw
}
