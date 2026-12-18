# Starts the @SLUG@ server on port 3000 (or the port you pass) and keeps it running.
param([int]$Port = 3000)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$cli = Join-Path $PSScriptRoot 'bin\spacetimedb-cli.exe'
$server = Start-Process -FilePath $cli -ArgumentList @('--root-dir', 'data', 'start', '--listen-addr', "0.0.0.0:$Port") -NoNewWindow -PassThru
try {
  for ($i = 0; $i -lt 60; $i++) {
    try { Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$Port/v1/ping" | Out-Null; break } catch { Start-Sleep 1 }
  }
  & $cli --root-dir data publish --no-config -s "http://127.0.0.1:$Port" -j module.js --delete-data=on-conflict --yes @SLUG@
  if ($LASTEXITCODE -ne 0) { throw "publish failed" }
  Write-Host "@SLUG@ server is running on port $Port. Close this window to stop."
  Wait-Process -Id $server.Id
} finally {
  if (-not $server.HasExited) { Stop-Process -Id $server.Id }
}
