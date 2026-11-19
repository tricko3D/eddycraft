# Native self-hosted runners for EddyCraft beta packages

The private source repository is `tricko3D/protocad`. The Windows and macOS packaging jobs no longer use GitHub-hosted machines, so an account billing restriction on GitHub-hosted runners does not need to block native packaging. Each script installs an **official GitHub Actions runner on the host OS**, not the existing Linux Docker runner.

## Windows x64

In a normal **64-bit Windows PowerShell** window, from a checkout of this repository:

```powershell
.\scripts\setup-windows-runner.ps1 install
```

This downloads the current official `actions/runner` Windows x64 package, checks GitHub's SHA-256 digest when available, registers against this private repository with label `eddycraft-windows`, then starts the runner in the foreground. Later, use:

```powershell
.\scripts\setup-windows-runner.ps1 start
.\scripts\setup-windows-runner.ps1 status
```

Keep the PowerShell window open for the runner to accept jobs. Ctrl+C stops it without removing registration. The runner is intentionally **not** a Windows service by default, avoiding service-account PATH, Rust toolchain and permission surprises. Git for Windows must be available for checkout. Native Tauri packaging additionally needs Microsoft C++ Build Tools (Desktop development with C++), Windows SDK and WebView2. The Actions workflow installs Node 22 and Rust.

## macOS (Apple Silicon or Intel)

On a **real Mac** with Xcode Command Line Tools and Node.js available:

```sh
bash scripts/setup-macos-runner.sh install
```

It detects ARM64 vs x64, downloads the current official macOS runner, checks GitHub's SHA-256 digest when supplied, registers with label `eddycraft-macos`, and installs/starts a per-user launchd service. The runner operates at user login, rather than as root. Manage it with:

```sh
bash scripts/setup-macos-runner.sh status
bash scripts/setup-macos-runner.sh stop
bash scripts/setup-macos-runner.sh start
```

By default it uses `~/actions-runner-eddycraft-macos`; set `EDDYCRAFT_RUNNER_DIR` beforehand for a different directory. It is **not** possible to create a native macOS DMG by running the Linux Docker runner on Windows.

## Registration

If an authenticated `gh` CLI has repository administration permission, the scripts automatically obtain a short-lived registration token via the GitHub API. Otherwise they ask for the one-hour token from:

https://github.com/tricko3D/protocad/settings/actions/runners/new

They never put tokens in the repo. The runner installation directories are outside the repository, so registration state and runner workspaces are not committed. Do not point a public/fork pull-request workflow at machines with personal files or secrets. Keep the host OS, actions and runner updated.

## Workflow and Mac opt-in

The beta packaging workflow in `.github/workflows/beta-packages.yml` has a **manual workflow_dispatch trigger**. A source push does not automatically publish a beta. Run it from GitHub Actions after the native Windows runner is listed as **Online**.

The Windows job targets `[self-hosted, Windows, eddycraft-windows]`.

The macOS job is **disabled by default**, to prevent a missing Mac runner blocking Windows. Once a native Mac runner is online, set repository Actions variable `EDDYCRAFT_ENABLE_MACOS_BETA=true` and run the workflow manually. It will use `[self-hosted, macOS, eddycraft-macos]`.

The existing `[self-hosted, Linux, protobo-p9-docker]` runner remains responsible for verification/publishing jobs. It cannot build Windows or macOS packages.

A publishing job will run after successful Windows packaging and only uploads built binaries/checksums to the public docs repository. It also needs a narrowly scoped private secret `EDDYCRAFT_RELEASE_TOKEN` granting contents write to the public `tricko3D/eddy-craft-docs` repository. Without it, publishing fails closed. macOS is included only if enabled and successfully packaged.

**Release integrity:** the release is not complete until the compiled `.exe` (and optional `.dmg`) actually exist and are attached to the public release. The old source-only 0.3 beta has not been modified.
