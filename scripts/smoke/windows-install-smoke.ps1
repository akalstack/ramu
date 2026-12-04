# Installs the built Ramu-Setup.exe silently the way Squirrel installs it for a person, checks that the installed app
# made its Start menu shortcut and stays running, then uninstalls it and checks that it is gone. Run after
# `pnpm make --targets=@electron-forge/maker-squirrel` on Windows.
$ErrorActionPreference = 'Stop'

function Wait-Until([scriptblock]$Condition, [int]$Seconds, [string]$What) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  while (-not (& $Condition)) {
    if ((Get-Date) -gt $deadline) { throw "Timed out after ${Seconds}s waiting for $What" }
    Start-Sleep -Seconds 1
  }
}
# Waits for the program itself only: Start-Process -Wait would also wait for an app it left running.
function Invoke-Program([string]$File, [string[]]$Arguments, [string]$What) {
  $process = Start-Process -FilePath $File -ArgumentList $Arguments -PassThru
  $null = $process.Handle
  if (-not $process.WaitForExit(300000)) { throw "$What did not finish within 5 minutes" }
  if ($process.ExitCode -ne 0) { throw "$What exited with $($process.ExitCode)" }
}
function Stop-Ramu {
  Get-Process -Name Ramu -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}

$setup = Get-ChildItem dist/make/squirrel.windows/x64/*.exe | Select-Object -First 1
if (-not $setup) { throw 'No setup program in dist/make/squirrel.windows/x64; run pnpm make first.' }
$root = Join-Path $env:LOCALAPPDATA 'ramu'
$programs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$shortcut = { Get-ChildItem $programs -Recurse -Filter 'Ramu*.lnk' -ErrorAction SilentlyContinue | Select-Object -First 1 }

# A silent install runs the app's --squirrel-install event, which adds the shortcut, and skips the first launch.
Invoke-Program $setup.FullName @('--silent') 'Setup'
Wait-Until { Test-Path (Join-Path $root 'Update.exe') } 60 'Update.exe'
Wait-Until { Get-ChildItem $root -Directory -Filter 'app-*' | Where-Object { Test-Path (Join-Path $_.FullName 'Ramu.exe') } } 60 'the installed app'
$executable = Get-ChildItem $root -Directory -Filter 'app-*' | Sort-Object Name | Select-Object -Last 1 | ForEach-Object { Join-Path $_.FullName 'Ramu.exe' }
Wait-Until $shortcut 60 'the Start menu shortcut'
Write-Host "Installed $executable with shortcut $((& $shortcut).FullName)"
Stop-Ramu

# The app keeps its data in a throwaway profile, so the check leaves nothing of this machine's behind.
$profileDir = Join-Path $env:RUNNER_TEMP "ramu-install-smoke-$PID"
$env:RAMU_USER_DATA = Join-Path $profileDir 'profile'
$env:RAMU_WORKTREES = Join-Path $profileDir 'worktrees'
$env:RAMU_FAKE_AGENT = '1'
$app = Start-Process -FilePath $executable -PassThru
$null = $app.Handle
Start-Sleep -Seconds 30
if ($app.HasExited) { throw "The installed app exited within 30 seconds with code $($app.ExitCode)" }
$app.Refresh()
if ($app.MainWindowHandle -eq 0) { Write-Warning 'The installed app is running but has no main window yet' }
if (-not (Get-ChildItem $env:RAMU_USER_DATA -ErrorAction SilentlyContinue)) { throw 'The installed app wrote nothing to its profile' }
Write-Host 'The installed app started and stayed up for 30 seconds'
Stop-Ramu
Remove-Item Env:RAMU_USER_DATA, Env:RAMU_WORKTREES, Env:RAMU_FAKE_AGENT

# Uninstalling runs the app's --squirrel-uninstall event, which removes the shortcut, then deletes the app.
Invoke-Program (Join-Path $root 'Update.exe') @('--uninstall', '-s') 'Uninstall'
Wait-Until { -not (Get-ChildItem $root -Directory -Filter 'app-*' -ErrorAction SilentlyContinue) } 60 'the app to be removed'
Wait-Until { -not (& $shortcut) } 30 'the Start menu shortcut to be removed'
Remove-Item $profileDir -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Uninstalled cleanly'
