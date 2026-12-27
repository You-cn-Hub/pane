$ErrorActionPreference = 'Stop'
$csc = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
foreach ($name in 'Picker','IconReader') {
    $source = Join-Path $PSScriptRoot "desktop/$name.cs"
    $output = Join-Path $PSScriptRoot "desktop/$name.exe"
    & $csc /nologo /codepage:65001 /target:winexe "/out:$output" $source
    if ($LASTEXITCODE -ne 0) { throw "Failed to compile $name" }
}
