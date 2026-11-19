# Native GitHub Actions runners

The native runner scripts register to the **private** `tricko3D/protocad` repository. They do not make application source public. The packaging workflow is `.github/workflows/release.yml`, which reads the version from app metadata and is manually triggered on `main`.

## Windows

From the checked-out app repository, in native 64-bit Windows PowerShell (not WSL or Docker):

```powershell
.\scripts\setup-windows-runner.ps1 install
```

The script downloads the official GitHub Actions runner, checks its SHA-256 where supplied, registers label `eddycraft-windows`, then starts in the foreground. Keep PowerShell open. To resume:

```powershell
.\scripts\setup-windows-runner.ps1 start
.\scripts\setup-windows-runner.ps1 status
```

Native Windows packaging needs Git for Windows, MSVC C++ Build Tools, Windows SDK, and WebView2. The workflow installs Node 22 and Rust. This setup does not register a Windows service.

## macOS

On an actual Mac, with Xcode Command Line Tools and Node.js installed:

```sh
bash scripts/setup-macos-runner.sh install
```

This installs the official runner for the host architecture, registers `eddycraft-macos`, and starts a per-user launchd LaunchAgent. Manage with `bash scripts/setup-macos-runner.sh start|stop|status`. A Linux Docker runner cannot package a macOS disk image.

## Registration and release

When authenticated `gh` has sufficient repository permission, scripts obtain one-time tokens through the GitHub API. Otherwise use the token from https://github.com/tricko3D/protocad/settings/actions/runners/new. Keep tokens out of the repository and chat.

The Linux self-hosted Docker runner `protobo-p9-docker` runs the shared verification workflow on `main`, `dev`, and `p9`, and publishes binaries. The **Release desktop binaries** workflow is manually triggered from `main`. It always requires the Windows runner; `include_macos` optionally requires the Mac runner. A requested Mac build failure blocks the release. Public downloads are direct `.exe`/`.dmg` assets.

Publishing requires a secret named `EDDYCRAFT_RELEASE_TOKEN` in the private source repo, with Contents write permission on `tricko3D/eddy-craft-docs`. Unsigned builds can cause SmartScreen and Gatekeeper prompts. See [ci-release.md](ci-release.md) for release checks and client-code limitations.
