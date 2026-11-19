# Windows development setup

EddyCraft is a **Tauri 2 desktop application**, not just a React project. `npm install` installs JavaScript dependencies but cannot install the Rust compiler or Microsoft native build tools.

The supported development platform is Windows 10/11.

## Toolchain

**1. Node.js**

Install Node.js 22+ (LTS preferred): https://nodejs.org/en/download

PowerShell:

```powershell
node --version
npm --version
```

**2. Microsoft C++ Build Tools and Windows SDK**

Install [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) or the equivalent Visual Studio installation. In the installer, select **Desktop development with C++**, including MSVC x64/x86 build tools and a Windows SDK. This is needed for native Rust linking.

**3. Rust and Cargo**

Install the official Rust toolchain with PowerShell:

```powershell
winget install --id Rustlang.Rustup
```

Alternatively, use https://rust-lang.org/tools/install/. When prompted, choose the default **MSVC** toolchain. After installation, **close and reopen PowerShell and VS Code terminals**.

```powershell
rustup default stable-msvc
cargo --version
rustc --version
```

If `cargo` is installed but PowerShell still reports it missing, reopen the terminal. For a temporary PATH update in the current session:

```powershell
$env:Path += ";$env:USERPROFILE\.cargo\bin"
```

Rust tools normally live in `%USERPROFILE%\.cargo\bin`.

**4. Microsoft Edge WebView2 Runtime**

Tauri uses WebView2 on Windows. It is generally present on Windows 10/11. If missing, install the [Evergreen Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/).

## Install and run EddyCraft

From PowerShell at the repository root:

```powershell
npm install
npm run doctor
npm run tauri:dev
```

The `doctor` command checks Node, Cargo, the Rust MSVC target, and Microsoft C++ toolchain detection before launching. `npm run tauri:dev` also runs the same check automatically, so you get actionable errors rather than an opaque `cargo metadata` failure.

Local verification, without uploading or running any GitHub Actions, is available through:

```powershell
npm run test:local
```

This runs prerequisite diagnostics, Vitest, TypeScript/production frontend build and Rust unit tests. To run all checks **and then launch** the native application only if they pass:

```powershell
npm run tauri:dev:checked
```

Cargo uses the local build cache, so repeated tests avoid recompiling unchanged Rust dependencies. The GitHub workflow is temporarily stored as `.github/workflows/verify.yml.bak` and is not active.

First native compilation may take longer than frontend startup because Cargo builds the Rust dependency graph. Subsequent builds reuse its compiled outputs.

Frontend-only preview, **without native Open/Save**, can use:

```powershell
npm run dev
```

## If development still fails

| Symptom | Likely cause |
| --- | --- |
| `cargo metadata ... program not found` | Rust/Cargo missing or PowerShell PATH not refreshed |
| `link.exe not found`, `LNK...` | MSVC C++ workload or Windows SDK not installed |
| `rustc` host ends in `-gnu` | Switch to `rustup default stable-msvc` |
| Blank Windows application | Check WebView2 installation, browser console and rendering |
| Browser works but native Save/Open fails | Use `tauri:dev`, not frontend-only `dev` |

## Dependency audit messages

`npm install` may report vulnerability advisories. These are **separate from native toolchain setup**. Inspect advisories and whether they affect development-only packages:

```powershell
npm audit
npm audit --omit=dev
```

Do not automatically use `npm audit fix --force`, because it can introduce major, breaking dependency upgrades. Vulnerabilities must be triaged by affected package and dependency path. CI uses an independent Windows build to verify native compilation.

## References

- Tauri: https://v2.tauri.app/start/prerequisites/
- Rust: https://rust-lang.org/tools/install/
- WebView2: https://developer.microsoft.com/en-us/microsoft-edge/webview2/


## Application diagnostics

EddyCraft writes important native and frontend warnings, import/model-conversion
failures, and uncaught UI errors to **one app-data `app.log`**. Help > Application
log shows recent lines and can export the complete file. You do not need to
find separate logs for KiCad, model conversion, or individual operations.

The app imports relevant history from older log locations when upgrading.
For failed Rust/TypeScript compilation *before EddyCraft starts*, the compiler
output remains in the terminal because the application cannot run its logger.
