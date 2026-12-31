$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Drawing,System.Runtime.WindowsRuntime
Add-Type 'using System;using System.Runtime.InteropServices;public static class PaneScale{[DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr v);}'
if([PaneScale]::SetThreadDpiAwarenessContext([IntPtr](-4)) -eq [IntPtr]::Zero){throw 'dpi'}
[Console]::WriteLine('ready')
$rect=[Console]::ReadLine()
if(!$rect){exit 0}
$x,$y,$w,$h=[int[]]($rect.Split(','))
if($w -lt 8 -or $h -lt 8 -or $w -gt 4096 -or $h -gt 4096 -or $w*$h -gt 10000000){throw 'rect'}
$image=[Drawing.Bitmap]::new($w,$h)
$graphics=[Drawing.Graphics]::FromImage($image)
$stream=[IO.MemoryStream]::new()
try{
 $graphics.CopyFromScreen($x,$y,0,0,$image.Size)
 [Console]::WriteLine('captured')
 $image.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
}finally{$graphics.Dispose();$image.Dispose()}
$stream.Position=0
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$asTask=[System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation' + [char]96 + '1'}|Select-Object -First 1
function Read-PaneOperation($operation,[type]$type){
 $task=$asTask.MakeGenericMethod($type).Invoke($null,@($operation))
 $task.GetAwaiter().GetResult()
}
$random=[System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($stream)
try{
 $decoder=Read-PaneOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($random)) ([Windows.Graphics.Imaging.BitmapDecoder])
 $bmp=Read-PaneOperation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
 $engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
 if(!$engine){throw 'language'}
 $result=Read-PaneOperation ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
 $lines=foreach($line in $result.Lines){$line.Text -replace '(?<=[\u3400-\u9fff]) (?=[\u3400-\u9fff])',''}
 @{text=($lines -join [Environment]::NewLine);language=$engine.RecognizerLanguage.LanguageTag}|ConvertTo-Json -Compress
}finally{if($bmp){$bmp.Dispose()};$random.Dispose();$stream.Dispose()}
