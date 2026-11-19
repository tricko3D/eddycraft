# macOS development and local build

EddyCraft is a Tauri 2 desktop application. macOS uses Apple's WKWebView
rather than Windows WebView2. The first release workflow for macOS is
**local**, not GitHub Actions. Builds have not yet been tested on a Mac.

## Prerequisites

Install **Node.js 22 or later**, **Rust stable with Cargo**, and Apple's Xcode
Command Line Tools. Full Xcode is optional for a local desktop build.

In Terminal:

```bash
xcode-select --install
xcode-select -p
clang --version
```

Install Rust from https://rustup.rs if missing. Then check:

```bash
node --version
npm --version
rustup show active-toolchain
cargo --version
```

Apple Silicon normally uses `aarch64-apple-darwin`, Intel Macs use
`x86_64-apple-darwin`. The command below builds **for the architecture of
the Mac that runs it**, not a universal binary.

## Build the macOS application

From the project root:

```bash
npm install
npm run build:mac
```

`build:mac` checks native prerequisites, generates macOS icons from
`src-tauri/icon.svg`, then runs the full local test suite (including Rust
unit tests), and builds both the `.app` and `.dmg` packages. It stops before packaging if a test
or prerequisite fails. The command refuses to package on a non-Mac host.

Successful bundle outputs should be:

```text
src-tauri/target/release/bundle/macos/EddyCraft.app
src-tauri/target/release/bundle/dmg/EddyCraft_*.dmg
```

The exact DMG filename includes the version and target architecture.

For faster iteration without creating a DMG, first generate the
platform icon on a fresh checkout, then run:

```bash
npm run tauri:icon
npm run tauri:dev:checked
```

That runs local tests and launches the native Tauri development window.
`npm run tauri:dev` omits the full test suite. `npm run dev` is only a
web preview and cannot exercise native file dialogs or KiCad integration.

macOS package selection is configured in
`src-tauri/tauri.macos.conf.json`, which Tauri merges automatically on macOS;
Windows keeps its existing NSIS configuration. The icon is generated as part
of `build:mac`, so a freshly cloned repository does not need a checked-in
`.icns` binary.

## KiCad models and footprint libraries

For KiCad import and conversion, install KiCad 9 or later with its bundled
libraries. The normal application-bundle location for the CLI is:

```text
/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli
```

EddyCraft searches there even when Finder does not provide the shell PATH.
It also searches `Contents/SharedSupport` for the installed symbol,
footprint and 3D model libraries, and
`~/Library/Preferences/kicad/<version>.0/fp-lib-table` for registered
footprint libraries and path variables.

A nonstandard KiCad installation can be specified before starting EddyCraft:

```bash
export KICAD_CLI="/path/to/kicad-cli"
npm run tauri:dev
```

For a packaged `.app` launched from Finder, shell-defined environment
variables such as `KICAD_CLI` may not be inherited. For that case, the
standard KiCad location or the GUI's configured KiCad executable is preferred.

## Local build vs distribution

An unsigned, unnotarized local macOS build is for testing. Other Macs may
block it through Gatekeeper. Public distribution requires Apple Developer
signing and notarization; `build:mac` does not claim to perform either.

A macOS `.app` or `.dmg` **cannot be produced by running the Windows
command**. Use a Mac for these bundles. For Intel + Apple Silicon universal
releases, configure both Rust targets and use the appropriate Tauri universal
target separately, after validating native builds on each architecture.

If a build fails before EddyCraft starts, the compiler's diagnostics appear
in Terminal. After startup, runtime warnings and errors are in the single
application log under **Help > Application log**.

## References

- [Tauri macOS prerequisites](https://v2.tauri.app/start/prerequisites/)
- [Tauri macOS application bundle](https://v2.tauri.app/distribute/macos-application-bundle/)
- [Tauri DMG distribution](https://v2.tauri.app/distribute/dmg/)
- [KiCad CLI executable](https://docs.kicad.org/master/en/cli/cli.html)
