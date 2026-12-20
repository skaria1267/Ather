$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:RUNNER_TEMP 'Aether 安装测试'
$exe = Join-Path $dir 'aether.exe'
function Invoke-Installer([string]$Program, [string]$Arguments) {
  $p = Start-Process -FilePath $Program -ArgumentList $Arguments -PassThru
  if (!$p.WaitForExit(90000)) { $p.Kill(); throw "Installation timed out" }
  if ($p.ExitCode -ne 0) {throw "Installer exit code $($p.ExitCode)"}
}
function Test-Window {
  $p = Start-Process $exe -PassThru
  try {Start-Sleep 5; $p.Refresh(); if($p.HasExited -or $p.MainWindowHandle -eq 0){throw 'Installed app did not start'}}
  finally {if(!$p.HasExited){Stop-Process -Id $p.Id -Force; $p.WaitForExit()}}
}
if(Test-Path -LiteralPath $dir){throw 'Needs clean temporary directory'}
$prior = Join-Path $env:RUNNER_TEMP 'previous-installer.exe'
gh release download v0.2.0 -R $env:GITHUB_REPOSITORY -p Aether-Setup.exe -O $prior
if($LASTEXITCODE){throw 'Missing previous installer'}
$expected = (gh release download v0.2.0 -R $env:GITHUB_REPOSITORY -p SHA256.txt -O - | Select-String 'Aether-Setup.exe$').Line.Split(' ')[0]
if ((Get-FileHash $prior).Hash -ne $expected) {throw 'Mismatched previous installer'}
Remove-Item Env:GH_TOKEN
Invoke-Installer $prior "/S /D=$dir"
Test-Window
$old = (Get-FileHash $exe).Hash
Invoke-Installer 'out/Aether-Setup.exe'  "/S /D=$dir"
Write-Host "Installed" (Get-Item $exe).VersionInfo.ProductVersion
if ((Get-FileHash $exe).Hash -eq $old) {throw "Old app still installed"}
$upgradeHash=(Get-FileHash $exe).Hash
Test-Window
$uninstaller = Join-Path $dir 'uninstall.exe'
Invoke-Installer $uninstaller "/S _?=$dir"
Start-Sleep 3
if (Test-Path -LiteralPath $exe) {throw 'Uninstall left binary behind'}
# Compare two installations from the same package. Tauri may patch the packaged
# binary and NSIS does not guarantee a predictable 7-Zip member name.
Invoke-Installer 'out/Aether-Setup.exe' "/S /D=$dir"
if ((Get-FileHash $exe).Hash -ne $upgradeHash) {throw 'Fresh and upgraded installations differ'}
Test-Window
Invoke-Installer $uninstaller "/S _?=$dir"
Start-Sleep 3
if (Test-Path -LiteralPath $exe) {throw 'Fresh uninstall left binary behind'}
Write-Host 'PASS: upgrade, start, uninstall and clean reinstall match on Windows runner'
