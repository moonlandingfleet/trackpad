param(
  [Parameter(Mandatory = $true)][string]$AdbPath,
  [int]$TimeoutSec = 15,
  [string]$LocalPort = '3333',
  [string]$DevicePort = '3333'
)

$ErrorActionPreference = 'Stop'
$sw = [Diagnostics.Stopwatch]::StartNew()

$psi = New-Object Diagnostics.ProcessStartInfo
$psi.FileName = $AdbPath
$psi.Arguments = "reverse tcp:$LocalPort tcp:$DevicePort"
$psi.UseShellExecute = $false
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true

$p = [Diagnostics.Process]::Start($psi)
$outTask = $p.StandardOutput.ReadToEndAsync()
$errTask = $p.StandardError.ReadToEndAsync()

if (-not $p.WaitForExit($TimeoutSec * 1000)) {
  Write-Host "[TIMEOUT] adb reverse did not finish within ${TimeoutSec}s - killing it."
  try { $p.Kill() } catch {}
  exit 9
}

$out = $outTask.Result
$err = $errTask.Result
if ($out) { Write-Host $out.TrimEnd() }
if ($err) { Write-Host $err.TrimEnd() }
Write-Host ('[TIMER] adb reverse took {0:n1}s' -f $sw.Elapsed.TotalSeconds)
exit $p.ExitCode
