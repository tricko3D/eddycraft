# Rust bootstrap for native self-hosted Windows x64 GitHub Actions runners.
# Does not use Bash, WSL or a Unix shell. Downloads official rustup only
# when there is no existing rustup executable on the runner host.
$ErrorActionPreference = 'Stop'

if ($env:RUNNER_OS -ne 'Windows') {
  throw 'This bootstrap is only supported on native Windows Actions runners.'
}

if (-not [Environment]::Is64BitOperatingSystem -or -not [Environment]::Is64BitProcess) {
  throw 'EddyCraft Windows packaging requires a 64-bit Windows runner.'
}

$toolchain = 'stable-x86_64-pc-windows-msvc'
$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
$rustupExe = Join-Path $cargoBin 'rustup.exe'

if (-not (Test-Path $rustupExe)) {
  $existing = Get-Command rustup.exe -ErrorAction SilentlyContinue
  if ($existing) {
    $rustupExe = $existing.Source
    $cargoBin = Split-Path -Parent $rustupExe
  } else {
    # Official Rust project rustup binary, using the MSVC host (not WSL).
    $installerUrl = 'https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe'
    $installerPath = Join-Path $env:RUNNER_TEMP 'eddycraft-rustup-init.exe'
    Write-Host "Rustup is missing; installing native Windows MSVC Rust from $installerUrl"
    try {
      Invoke-WebRequest -Uri $installerUrl -UseBasicParsing -OutFile $installerPath
      & $installerPath -y --default-host x86_64-pc-windows-msvc --default-toolchain $toolchain --profile minimal --no-modify-path
      if ($LASTEXITCODE -ne 0) {
        throw "rustup-init.exe failed (exit code $LASTEXITCODE)"
      }
    } finally {
      Remove-Item -Path $installerPath -Force -ErrorAction SilentlyContinue
    }
    if (-not (Test-Path $rustupExe)) {
      throw "rustup.exe was not installed at $rustupExe"
    }
  }
}

# A runner started before Rust was installed may not have .cargo\bin in PATH.
# Persist it for subsequent steps and also update the current PowerShell step.
$env:PATH = "$cargoBin;$env:PATH"
if ($env:GITHUB_PATH) {
  Add-Content -LiteralPath $env:GITHUB_PATH -Value $cargoBin -Encoding utf8
}

Write-Host "Ensuring Rust $toolchain is installed..."
& $rustupExe toolchain install $toolchain --profile minimal
if ($LASTEXITCODE -ne 0) { throw "Rust toolchain installation failed: $LASTEXITCODE" }

# Use Windows MSVC rather than a previously configured GNU/WSL default.
& $rustupExe default $toolchain
if ($LASTEXITCODE -ne 0) { throw "Unable to select Windows MSVC toolchain: $LASTEXITCODE" }

& rustc -vV
if ($LASTEXITCODE -ne 0) { throw 'rustc is unavailable after setup' }
& cargo --version
if ($LASTEXITCODE -ne 0) { throw 'cargo is unavailable after setup' }

Write-Host 'Rust MSVC toolchain ready. No Bash or WSL used.'
