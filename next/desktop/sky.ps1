$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$text=''
if($env:PANE_ACTION -eq 'voice'){
 Add-Type -AssemblyName System.Speech
 $available=[System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
 $info=$available | Where-Object {$_.Culture.Name -eq 'zh-CN'} | Select-Object -First 1
 if(!$info){$info=$available | Select-Object -First 1}
 if(!$info){throw 'no-recognizer'}
 $engine=[System.Speech.Recognition.SpeechRecognitionEngine]::new($info)
 try{
   $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
   $engine.SetInputToDefaultAudioDevice()
   $result=$engine.Recognize([TimeSpan]::FromSeconds(6))
   if($result){$text=$result.Text}
 }finally{$engine.Dispose()}
}elseif($env:PANE_ACTION -eq 'inspect'){
 Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase,System.Windows.Forms
 Start-Sleep -Milliseconds 3000
 $p=[Windows.Forms.Cursor]::Position
 $node=[Windows.Automation.AutomationElement]::FromPoint([Windows.Point]::new($p.X,$p.Y))
 $info=$node.Current
 if(!$info.IsPassword -and !$info.IsOffscreen -and $info.ControlType.ProgrammaticName -match '^ControlType\.(Button|MenuItem|TabItem|CheckBox|RadioButton|Hyperlink|ComboBox|SplitButton|ListItem|TreeItem|ToolBar)$'){
   $text=($info.LocalizedControlType+' · '+$info.Name).Trim()
   if(!$info.Name){$text=''}
 }
}
@{text=$text.Substring(0,[Math]::Min($text.Length,140))}|ConvertTo-Json -Compress
