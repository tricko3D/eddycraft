# Native Windows x64 GitHub Actions runner for EddyCraft packaging.
# PowerShell 5.1+, run in an ordinary PowerShell window (not WSL/Docker).
# First use:  .\scripts\setup-windows-runner.ps1 install
# Next time:  .\scripts\setup-windows-runner.ps1 start
# Check:      .\scripts\setup-windows-runner.ps1 status
# The runner operates in the foreground. Ctrl+C stops it without unregistering.
[CmdletBinding()]
param(
  [ValidateSet('install', 'start', 'status')]
  [string]$Action = 'install',
  [string]$Directory = (Join-Path $env:USERPROFILE 'actions-runner-eddycraft-windows')
)

$ErrorActionPreference = 'Stop'
$repo = 'tricko3D/protocad'
$runnerName = "$($env:COMPUTERNAME)-eddycraft-windows"
$runnerLabel = 'eddycraft-windows'
$runnerUrl = "https://github.com/$repo"
$runnerConfig = Join-Path $Directory '.runner'

if (-not [Environment]::Is64BitOperatingSystem -or -not [Environment]::Is64BitProcess -or
    $env:PROCESSOR_ARCHITECTURE -eq 'ARM64') {
  throw 'This script provisions a native Windows x64 runner. Run in 64-bit PowerShell on x64 Windows.'
}

if ($Action -eq 'status') {
  if (Test-Path $runnerConfig) {
    Write-Host "Registered runner directory: $Directory"
    Get-Process -Name 'Runner.Listener' -ErrorAction SilentlyContinue |
      Select-Object Id, ProcessName, StartTime
    Write-Host 'Check online/busy state in GitHub > Settings > Actions > Runners.'
  } else {
    Write-Host "Not registered at $Directory"
  }
  return
}

if ($Action -eq 'start' -and -not (Test-Path $runnerConfig)) {
  throw 'Runner not configured. Run the script with install first.'
}

if ($Action -eq 'install' -and -not (Test-Path $runnerConfig)) {
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw 'Git for Windows is required by actions/checkout. Install Git for Windows first.'
  }
  [Net.ServicePointManager]::SecurityProtocol =
    [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/actions/runner/releases/latest' -Headers @{
    'User-Agent' = 'EddyCraft-native-runner-setup'
    'Accept' = 'application/vnd.github+json'
  }
  $version = $release.tag_name.TrimStart('v')
  $archiveName = "actions-runner-win-x64-$version.zip"
  $asset = $release.assets | Where-Object { $_.name -eq $archiveName } | Select-Object -First 1
  if (-not $asset) { throw "GitHub runner release does not contain $archiveName" }
  New-Item -Path $Directory -ItemType Directory -Force | Out-Null
  $archivePath = Join-Path $Directory $archiveName

  Write-Host "Downloading official runner $version..."
  try {
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $archivePath -UseBasicParsing
    $digest = [string]$asset.digest
    if ($digest.StartsWith('sha256:')) {
      $expected = $digest.Substring(7).ToLowerInvariant()
      $actual = (Get-FileHash -Path $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($actual -ne $expected) { throw 'Runner archive checksum mismatch.' }
    } else {
      Write-Warning 'GitHub did not provide an asset SHA-256 digest; check the official release before use.'
    }
    Expand-Archive -Path $archivePath -DestinationPath $Directory -Force
  } finally {
    Remove-Item -Path $archivePath -Force -ErrorAction SilentlyContinue
  }
  if (-not (Test-Path (Join-Path $Directory 'config.cmd'))) {
    throw 'Runner download did not produce config.cmd.'
  }

  $registrationToken = ''
  if (Get-Command gh -ErrorAction SilentlyContinue) {
    # Optional authenticated GitHub CLI path. Do not echo the token.
    try {
      $registrationToken = ((& gh api -X POST "repos/$repo/actions/runners/registration-token" --jq .token 2>$null) -join '').Trim()
      if ($LASTEXITCODE -ne 0) { $registrationToken = '' }
    } catch {
      $registrationToken = ''
    }
  }

  if (-not $registrationToken) {
    Write-Host "Open $runnerUrl/settings/actions/runners/new"
    Write-Host 'Choose Windows x64, and copy ONLY the one-hour registration token from config.cmd.'
    $secureToken = Read-Host 'Paste the one-time runner registration token' -AsSecureString
    $handle = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
    try {
      $registrationToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($handle)
    } finally {
      [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($handle)
      $secureToken.Dispose()
    }
  }
  if ([string]::IsNullOrWhiteSpace($registrationToken)) { throw 'Registration token is empty.' }

  Push-Location $Directory
  try {
    Write-Host "Registering $runnerName with label $runnerLabel..."
    & .\config.cmd --unattended --url $runnerUrl --token $registrationToken --name $runnerName --labels $runnerLabel --work '_work'
    if ($LASTEXITCODE -ne 0) { throw 'GitHub runner registration failed.' }
  } finally {
    $registrationToken = $null
    Pop-Location
  }
}

if (-not (Test-Path $runnerConfig)) { throw 'Runner is not configured.' }
Write-Host ''
Write-Host "Starting native Windows runner ($runnerLabel). Keep this PowerShell window open."
Write-Host 'Ctrl+C stops the runner without unregistering it.'
Write-Host 'Build requirements: MSVC C++ Build Tools, Windows SDK, Rust and Node (workflow provisions the latter two).'
Push-Location $Directory
try {
  & .\run.cmd
  if ($LASTEXITCODE -ne 0) { throw "Runner stopped with exit code $LASTEXITCODE." }
} finally {
  Pop-Location
}
