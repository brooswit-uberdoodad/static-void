# What somebody at the computer does to a window of the app that its page can't:
# for windows-check.cjs. Windows' own names for what is in a window are used, so
# its windows have to be in English.
#   -Do pick -Text FOLDER    in the folder window: types it and presses Select Folder
#   -Do press -Text NAME     presses a button of the message that is up, and says what that says
#   -Do key -Text KEYS       presses keys in the one window that the app has, as SendKeys writes them
#   -Do size -Text W,H       makes the one window that the app has that wide and high, its frame included
#   -Do close                closes the one window that the app has, as its X does
#   -Do shoot -Text FILE     a picture of the screen
param([Parameter(Mandatory)][int]$App, [Parameter(Mandatory)][string]$Do, [string]$Text, [int]$Seconds = 20)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type -Namespace StaticVoid -Name Native -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr window, uint message, System.IntPtr w, System.IntPtr l);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern System.IntPtr SendMessage(System.IntPtr window, uint message, System.IntPtr w, string text);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr window);
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool MoveWindow(System.IntPtr window, int x, int y, int width, int height, bool paint);'
$auto = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]

function Where-Is($property, $value) { New-Object System.Windows.Automation.PropertyCondition($property, $value) }
function Windows-OfApp { @($auto::RootElement.FindAll($scope::Children, (Where-Is $auto::ProcessIdProperty $App))) }
# Until there is one: a window takes a moment.
function Wait-For([scriptblock]$look, [string]$what) {
  $until = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $until) { $found = & $look; if ($found) { return $found }; Start-Sleep -Milliseconds 200 }
  throw "There is no $what, only:`n" + ((Windows-OfApp | ForEach-Object { Said $_ 0 }) -join "`n")
}
# What is in a window, for whoever has to find out why something isn't found.
function Said($it, $depth) {
  if ($depth -gt 7) { return }
  $now = $it.Current
  '  ' * $depth + "$($now.ControlType.ProgrammaticName -replace 'ControlType.') '$($now.Name)' $($now.ClassName) #$($now.AutomationId)"
  if ($now.ClassName -notin 'DirectUIHWND', 'Chrome_RenderWidgetHostHWND') { foreach ($child in $it.FindAll($scope::Children, [System.Windows.Automation.Condition]::TrueCondition)) { Said $child ($depth + 1) } }
}
function Find-Dialog {
  foreach ($window in Windows-OfApp) {
    if ($window.Current.ClassName -eq '#32770') { return $window }
    $inside = $window.FindFirst($scope::Children, (Where-Is $auto::ClassNameProperty '#32770'))
    if ($inside) { return $inside }
  }
}
# Windows' older controls don't always say what can be done to them. They take the messages that they always took.
function Press($dialog, $button) {
  $way = $null
  # A button of a message is only drawn there: the message itself is told its number.
  if ($button.Current.AutomationId -match '^CommandButton_(\d+)$') { [void][StaticVoid.Native]::PostMessage([IntPtr]$dialog.Current.NativeWindowHandle, 0x466, [IntPtr][int]$Matches[1], [IntPtr]::Zero) }
  elseif ($button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$way)) { $way.Invoke() }
  else { [void][StaticVoid.Native]::PostMessage([IntPtr]$button.Current.NativeWindowHandle, 0xF5, [IntPtr]::Zero, [IntPtr]::Zero) }
}
function Find-Button($dialog, $name) {
  foreach ($it in $dialog.FindAll($scope::Descendants, (Where-Is $auto::NameProperty $name))) {
    if ($it.Current.ClassName -in 'Button', 'CCPushButton' -or $it.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button) { return $it }
  }
}

function Find-Window { Wait-For { $all = @(Windows-OfApp); if ($all.Count -eq 1) { $all[0] } } 'one window of the app' }

switch ($Do) {
  'pick' {
    $dialog = Wait-For { Find-Dialog } 'folder window'
    # Its number in every such window of Windows; the search field has another.
    $field = Wait-For { $dialog.FindFirst($scope::Descendants, (New-Object System.Windows.Automation.AndCondition(
      (Where-Is $auto::ClassNameProperty 'Edit'), (Where-Is $auto::AutomationIdProperty '1152')))) } 'field for the folder'
    [void][StaticVoid.Native]::SendMessage([IntPtr]$field.Current.NativeWindowHandle, 0xC, [IntPtr]::Zero, $Text)
    $title = $dialog.Current.Name
    Press $dialog (Wait-For { Find-Button $dialog 'Select Folder' } 'button Select Folder')
    $title
  }
  'press' {
    # The one before it can still be there.
    $dialog, $button = Wait-For { $it = Find-Dialog; if ($it) { $its = Find-Button $it $Text; if ($its) { $it, $its } } } "message with a button $Text"
    @($dialog.FindAll($scope::Descendants, (Where-Is $auto::ControlTypeProperty ([System.Windows.Automation.ControlType]::Text))) | ForEach-Object { $_.Current.Name }) -join "`n"
    Press $dialog $button
  }
  'key' {
    $window = Find-Window
    $handle = [IntPtr]$window.Current.NativeWindowHandle
    [void](Wait-For {
      if ([StaticVoid.Native]::GetForegroundWindow() -eq $handle) { return $true }
      # What isn't in front may not put another there, unless a key was just pressed.
      [System.Windows.Forms.SendKeys]::SendWait('%')
      [void][StaticVoid.Native]::SetForegroundWindow($handle)
    } 'window of the app in front')
    [System.Windows.Forms.SendKeys]::SendWait($Text)
  }
  'size' {
    $width, $height = $Text -split ',' | ForEach-Object { [int]$_ }
    if (-not [StaticVoid.Native]::MoveWindow([IntPtr](Find-Window).Current.NativeWindowHandle, 10, 10, $width, $height, $true)) { throw "The window can't be made $Text" }
  }
  'close' {
    $window = Find-Window
    [void][StaticVoid.Native]::PostMessage([IntPtr]$window.Current.NativeWindowHandle, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
  }
  'shoot' {
    $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $picture = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
    [System.Drawing.Graphics]::FromImage($picture).CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
    $picture.Save($Text)
  }
  default { throw "It can't $Do" }
}
