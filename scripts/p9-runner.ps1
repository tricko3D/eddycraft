# Windows PowerShell 5.1+; requires Docker Desktop running Linux containers.
# Run: .\scripts\p9-runner.ps1 start
#      .\scripts\p9-runner.ps1 stop
#      .\scripts\p9-runner.ps1 status
[CmdletBinding()]
param(
  [ValidateSet('start', 'stop', 'status')]
  [string]$Action = 'start'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$composePath = Join-Path $root '.github\runner\compose.yml'
$composeArgs = @('compose', '-f', $composePath)

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw 'Docker was not found. Install Docker Desktop and enable Linux containers.'
}

& docker info --format '{{.ServerVersion}}' | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw 'Docker is not running. Start Docker Desktop first.'
}

if ($Action -eq 'stop') {
  & docker @composeArgs stop runner
  if ($LASTEXITCODE -ne 0) { throw 'Could not stop runner.' }
  Write-Host 'Runner stopped. It will be offline in GitHub.'
  return
}

if ($Action -eq 'status') {
  & docker @composeArgs ps --all runner
  return
}

Write-Host 'Building the isolated Linux verification image (cached on later starts)...'
& docker @composeArgs build runner
if ($LASTEXITCODE -ne 0) { throw 'Runner image build failed.' }

# Check the named Docker volume for a previous one-time registration.
# Override the ENTRYPOINT so this check cannot start a second runner.
# Windows PowerShell 5.1 turns redirected native stderr (including Docker's
# harmless "Network ... Creating" progress) into a NativeCommandError under
# ErrorActionPreference=Stop. Suppress it only for this probe, and use the
# native process exit code to distinguish registered from unregistered.
$previousErrorActionPreference = $ErrorActionPreference
try {
  $ErrorActionPreference = 'Continue'
  & docker @composeArgs run --rm --no-deps --entrypoint /bin/sh runner -c 'test -f /opt/actions-runner/.runner' 2>$null
  $probeExitCode = $LASTEXITCODE
} finally {
  $ErrorActionPreference = $previousErrorActionPreference
}
if ($probeExitCode -notin @(0, 1)) {
  throw "Runner registration check failed with Docker exit code $probeExitCode."
}
$registered = $probeExitCode -eq 0

if ($registered) {
  Write-Host 'Existing registration found. Starting the runner.'
  Write-Host 'Press Ctrl+C to stop. The runner remains registered for next time.'
  & docker @composeArgs up runner
  if ($LASTEXITCODE -ne 0) { throw 'Docker runner exited with an error.' }
  return
}

Write-Host ''
Write-Host 'First-time registration is required.'
Write-Host 'Open https://github.com/tricko3D/protocad/settings/actions/runners/new'
Write-Host 'Choose Linux/x64 and copy ONLY the token in the config.sh --token command.'
Write-Host 'Do not paste the token into chat or commit it to the repository.'
$token = Read-Host 'Paste the one-time registration token' -AsSecureString
$handle = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($token)
try {
  $env:RUNNER_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($handle)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($handle)
  $token.Dispose()
}
try {
  if ([string]::IsNullOrWhiteSpace($env:RUNNER_TOKEN)) { throw 'Registration token is empty.' }
  Write-Host 'Registering once. Press Ctrl+C to stop after the runner is listening.'
  # "run --rm" removes the registration-token-bearing container on exit.
  # The registered state alone survives in the Docker-managed volume.
  & docker @composeArgs run --rm --no-deps -e RUNNER_TOKEN runner
  if ($LASTEXITCODE -ne 0) { throw 'Registration or runner execution failed.' }
} finally {
  Remove-Item Env:RUNNER_TOKEN -ErrorAction SilentlyContinue
}
