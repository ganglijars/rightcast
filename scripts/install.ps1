# Builds Rightcast and installs it for the current user. Run again to update.
# Dependencies and build output stay in %LOCALAPPDATA%\Rightcast-build, so a
# project folder inside OneDrive does not sync hundreds of megabytes.
$ErrorActionPreference = 'Stop'
$source = Split-Path $PSScriptRoot -Parent
$build = Join-Path $env:LOCALAPPDATA 'Rightcast-build'
$target = Join-Path $env:LOCALAPPDATA 'Programs\Rightcast'
$exe = Join-Path $target 'Rightcast.exe'

function Invoke-Step($what, [scriptblock]$step) {
  Write-Host $what
  & $step
  if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)" }
}

New-Item -ItemType Directory -Force $build | Out-Null
foreach ($dir in 'src', 'assets') {
  robocopy (Join-Path $source $dir) (Join-Path $build "app\$dir") /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copying $dir failed" }
}
foreach ($f in 'package.json', 'package-lock.json') { Copy-Item (Join-Path $source $f) (Join-Path $build "app\$f") -Force }
Copy-Item (Join-Path $source 'scripts\package.mjs') (Join-Path $build 'app\package.mjs') -Force

Push-Location (Join-Path $build 'app')
try {
  Invoke-Step 'Installing dependencies...' { npm ci --no-audit --no-fund --loglevel=error }
  Invoke-Step 'Building...' { node package.mjs (Join-Path $build 'out') }
} finally { Pop-Location }

# Close the installed copy only, and give it a moment to save.
$running = Get-Process Rightcast -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
if ($running) {
  Write-Host 'Closing the running copy...'
  $running | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep 1
}

Write-Host 'Installing...'
robocopy (Join-Path $build 'out\Rightcast-win32-x64') $target /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'Copying the app failed' }

Start-Process $exe
Write-Host "Done. Rightcast is running, and it is in your Start menu. Installed in $target"
exit 0
