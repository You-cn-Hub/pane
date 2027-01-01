param([switch]$Enable,[switch]$Probe)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$listener=[Windows.UI.Notifications.Management.UserNotificationListener,Windows.UI.Notifications,ContentType=WindowsRuntime]::Current
$status=[Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus,Windows.UI.Notifications,ContentType=WindowsRuntime]
$item=[Windows.UI.Notifications.UserNotification,Windows.UI.Notifications,ContentType=WindowsRuntime]
$list=[System.Collections.Generic.IReadOnlyList`1].MakeGenericType($item)
$kind=[Windows.UI.Notifications.NotificationKinds,Windows.UI.Notifications,ContentType=WindowsRuntime]::Toast
$asTask=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'} | Select-Object -First 1
function Wait-PaneResult($operation,$type) {
 $task=$asTask.MakeGenericMethod($type).Invoke($null,@($operation))
 if(!$task.Wait(10000)){throw 'timeout'}
 return $task.Result
}
$access=$listener.GetAccessStatus()
if($Probe){if(!$asTask){throw 'unsupported'};Write-Output "$access";exit}
if($Enable -and "$access" -eq 'Unspecified'){$access=Wait-PaneResult ($listener.RequestAccessAsync()) $status}
if("$access" -ne 'Allowed'){Write-Output '{"denied":true}';exit}
$notifications=@(Wait-PaneResult ($listener.GetNotificationsAsync($kind)) $list)
$rows=@(foreach($n in ($notifications | Sort-Object CreationTime -Descending | Select-Object -First 80)){
 try{
   $appName=$n.AppInfo.DisplayInfo.DisplayName
   $binding=$n.Notification.Visual.GetBinding('ToastGeneric')
   if(!$binding){continue}
   $texts=@($binding.GetTextElements() | ForEach-Object {$_.Text} | Where-Object {$_})
   if(!$texts.Count){continue}
   $extra=($texts | Select-Object -Skip 1) -join ' '
   [pscustomobject]@{key=[string]$n.Id;time=$n.CreationTime.ToUnixTimeMilliseconds();source=$appName;appId=[string]$n.AppInfo.AppUserModelId;title=$texts[0];detail=$extra.Substring(0,[math]::Min(280,$extra.Length))}
 }catch{continue}
})
[pscustomobject]@{items=$rows}|ConvertTo-Json -Depth 4 -Compress
