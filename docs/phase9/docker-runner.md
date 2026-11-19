# On-demand Docker GitHub Actions runner for dev and p9

**19 November 2026:** The existing Docker runner now also verifies `dev`
(0.3 beta) using `.github/workflows/dev-docker-verify.yml`. The original
`p9` workflow, runner registration, Docker image and labels remain intact.

Run `npm run ci:docker` from the repository root. If GitHub CLI (`gh`) is
installed and authenticated, the command reruns the latest completed `dev`
Docker check, or uses the current queued one, then starts the runner. Without
GitHub CLI it still starts the runner to collect jobs queued automatically by
a push to `dev`.

```sh
npm run ci:docker
npm run ci:docker:status
npm run ci:docker:stop
```

`npm run ci:docker:start` only starts the runner without requesting a rerun.
The first launch may ask for a one-time GitHub Actions runner registration token,
entered privately in the terminal. The POSIX Bash launcher uses a separate
Compose volume from Windows PowerShell, so changing shell environments may
require another registration. GitHub self-hosted runs require GitHub Actions
to allow jobs on the repository; the runner does not bypass account limits.
The Linux Docker job checks frontend/Rust code, not native installers.



This is the fastest supported testing path for the Phase 9 Build Guide. It runs GitHub Actions inside a **Linux container on your Windows PC or MacBook**, without installing Node, Rust or Tauri dependencies directly on the host. You still run the native Protobo app yourself for visual acceptance.

**Target:** https://github.com/tricko3D/protocad, branch `p9` only.

**Files:**
- `.github/runner/Dockerfile`: Node 24, Rust, Linux Tauri test prerequisites and the pinned official GitHub Actions runner.
- `.github/runner/entrypoint.sh`: one-time runner registration followed by the foreground agent.
- `.github/runner/compose.yml`: non-root, bounded Docker service and persistent registration volume.
- `scripts/p9-runner.ps1`: Windows start, stop and status commands.
- `scripts/p9-runner.sh`: Mac start, stop and status, detecting Intel or Apple Silicon.
- `.github/workflows/p9-verify.yml`: automatically verifies each trusted push to `p9` and uploads logs.

## MacBook setup and daily use

Start Docker Desktop, then run this from the repository root on `p9`:

```bash
git pull --ff-only
bash scripts/p9-runner.sh start
```

The launcher detects the Docker engine architecture: Apple Silicon uses a native Linux ARM64 image, Intel uses Linux x64. Both use the same verification workflow and custom label `protobo-p9-docker`. The workflow can run on either online computer; it does not wait for both.

On first launch, open [New self-hosted runner](https://github.com/tricko3D/protocad/settings/actions/runners/new). Choose **Linux**, with the architecture printed by the script, and paste only the one-time registration token into the hidden terminal prompt. The container runs Linux even though the host is macOS. The launcher registers in a disposable container, removes its token, then starts the ordinary Compose service. Keep the terminal open. Ctrl+C stops it; later starts reuse the registration.

```bash
bash scripts/p9-runner.sh stop
bash scripts/p9-runner.sh status
```

Mac registrations are named `protobo-p9-mac-<hostname>-<architecture>`, with separate Compose projects and Docker volumes per architecture. They do not replace the Windows runner. The same 8 GB memory / 4 CPU limits apply. Docker must have enough resources available. These are Linux verification results, not a native macOS build, signing, installer or GUI check.

The launcher supports macOS system Bash 3.2. Nine mock-Docker launcher tests cover architecture selection, existing/first registration, token removal, failure handling, stop and status. Shell syntax and those tests passed during implementation. The actual Mac image build and first registration require an owner-run start; they have not been validated on a Mac in the agent environment.

## Windows first-time setup

1. Install [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/) if needed and start it. Use the **Linux containers** backend (WSL2 works).
2. Clone this repository locally (or update your existing clone) and switch to `p9`:

   ```powershell
   git fetch origin
   git switch p9
   git pull
   ```

3. Open the repository root in PowerShell and run:

   ```powershell
   .\scripts\p9-runner.ps1 start
   ```

   The script builds the image and checks whether the runner is already registered. On first launch it will ask for a **one-time GitHub runner registration token**.

4. Open **Repository Settings > Actions > Runners > New self-hosted runner** at [this page](https://github.com/tricko3D/protocad/settings/actions/runners/new). Choose **Linux / x64**. GitHub shows a command similar to `./config.sh --url ... --token ...`. Copy **only the registration token value** into the PowerShell prompt. Do not run GitHub's installation commands on Windows; the script performs registration inside Docker.

5. Wait for the terminal to show the runner is listening for jobs. Check [Settings > Actions > Runners](https://github.com/tricko3D/protocad/settings/actions/runners). The runner should appear online under the name `protobo-p9-docker`, with custom label `protobo-p9-docker`.

A registration token normally expires after one hour. It is needed **only on the first setup**. If the registration fails, obtain a fresh token through the same GitHub page. The PowerShell script does not save the token to a file. After registration, GitHub runner credentials are stored inside a **Docker named volume**, not in the host source directory.

The image includes Linux dependencies for `cargo test` on both `routing-core` and `src-tauri`. The full verification might still reveal a missing system package or an upstream dependency problem; if so, the failing job log is the evidence needed to adjust this image.

## Windows daily usage

**Start**, in a PowerShell terminal opened at the repository root:

```powershell
.\scripts\p9-runner.ps1 start
```

After the first registration, this does not ask for a token. Keep that terminal open. Press **Ctrl+C** to stop the foreground runner once the job finishes.

**Stop from another terminal** (for normal `docker compose up` sessions):

```powershell
.\scripts\p9-runner.ps1 stop
```

**Check container status:**

```powershell
.\scripts\p9-runner.ps1 status
```

GitHub leaves the registered runner visible as **offline** when stopped. No auto-start Windows service is installed, no ports are published, and the Docker container does not need inbound port forwarding.

The workflow triggers on **push to `p9` only**, not on pull requests or changes to `dev`. This means my commits to `p9` can queue automated verification even if your runner is currently offline. GitHub does not keep queued self-hosted jobs indefinitely, so start the runner when we're actively working. A failed job can be rerun in the GitHub Actions UI or with the connected GitHub integration where allowed. The newest p9 push cancels older pending/running checks to avoid testing obsolete commits.

The workflow uses the existing project script:

```bash
# If package-lock.json exists, the workflow uses npm ci;
# until then it uses npm install --no-save --package-lock=false.
npm run verify:local
```

The verification script runs tooling self-tests, TypeScript, Vitest, frontend bundling, routing-core Rust tests and Tauri Rust unit tests. The verification script generates the required Tauri icon assets from the committed SVG before Rust compilation. The current dev-derived repository does not contain a committed `package-lock.json`, so the workflow uses `npm install --no-save --package-lock=false` until a lockfile is introduced, then switches to reproducible `npm ci` automatically. Dependency versions are not fully pinned in the interim. It uploads `.verification/report.md` and `.verification/last-run.log` as a GitHub Actions artifact, including when the test step fails. Review results in the repository's **Actions** tab. This environment is **Linux**, so it cannot produce a Windows `.exe` installer or replace native Windows GUI animation testing.

## What is isolated and what is not

**Protections configured:**

- Docker runs the Linux runner as user `runner`, not root.
- The service drops Linux capabilities and disallows privilege escalation.
- No `--privileged`, Docker socket mount, host drive, source tree, user home directory, SSH directory or desktop path is mounted into the container.
- Only a Docker-managed `runner_state` volume persists registration files and the runner's workspace across restarts.
- A memory limit (8 GB), CPU limit (4 CPUs) and process limit (512) reduce resource contention.
- Workflows use a GitHub token restricted to repository content read, and `actions/checkout` does not persist Git credentials.
- CI triggers only for `p9` pushes. No `pull_request`, `pull_request_target`, `workflow_run` or untrusted fork events.

**Remaining risks:** Docker is isolation, **not a perfect security sandbox**. Jobs can make outbound network connections, and depending on Docker Desktop network settings can still reach services on your local network. Container escapes, malicious dependency-install scripts, a compromised trusted branch, and runner credential theft remain possible. Treat code that reaches this runner as trusted. The persistent Docker volume contains runner credentials and previous job data, so anyone with Docker administrator access can access those. Do not store secrets in the workflow. Keep Docker Desktop and the runner image updated. The downloaded official runner binary is checked against GitHub's published SHA-256 value.

For stronger isolation later, a disposable Windows VM or dedicated server remains an option. GitHub recommends ephemeral runners for stronger separation between jobs, but this setup deliberately uses a persistent runner for the simplest on/off workflow.

## Troubleshooting

**Linux container fails with `/usr/bin/env: 'bash\\r': No such file or directory` after Windows checkout:** The host Git settings converted the runner shell script to Windows CRLF. The `p9` Dockerfile now strips CRLF at image build time, and root `.gitattributes` enforces LF in future checkouts. Pull `p9` and run `.\\scripts\\p9-runner.ps1 start` again. The image rebuild should reuse cached installation layers, but Docker must recreate the entrypoint layer. Registration did **not** complete, so you may need a new one-hour GitHub registration token. Do not delete the Docker volume.

**Windows PowerShell reports `NativeCommandError: Network ... Creating` immediately after a successful Docker image build:** Earlier versions of `scripts/p9-runner.ps1` treated Docker Compose's normal stderr status output as a terminating PowerShell error during the registration probe. This has been fixed on `p9`. Pull the latest branch with `git pull` and run `.\scripts\p9-runner.ps1 start` again. **Do not delete the Docker volume or rebuild from scratch.** The built image and any registration state remain usable.

**Docker command not found:** Install/start Docker Desktop. Ensure Linux containers are enabled. The Windows launcher uses linux/amd64; the Mac launcher automatically selects native linux/arm64 or linux/amd64.

**Docker reports insufficient resources:** Docker Desktop needs enough free disk and memory to compile the Linux Tauri dependencies. Adjust `mem_limit` and `cpus` in `.github/runner/compose.yml` only if necessary.

**Runner never goes online:** Verify the correct repo registration token, GitHub Actions repository permissions, outbound network access and that the runner is still listed under Settings > Actions > Runners.

**Job stays queued:** Confirm the container shows `Listening for Jobs`, GitHub says the runner is online and the labels include `self-hosted`, `Linux`, and `protobo-p9-docker` (either `X64` or `ARM64` is accepted). A workflow pushed only on `p9` does not enable the manual **Run workflow** button on `dev`; use a new `p9` push or rerun an existing run.

**Image or runner needs upgrading:** Update the pinned `RUNNER_VERSION` and matching official x64 and ARM64 SHA-256 values in `.github/runner/Dockerfile`. A named volume preserves the already-installed runner binary, so after an upgrade you may need to remove the old registration and create a clean volume. Do not run `docker compose down -v` casually, it deletes saved runner state.

**Remove the runner permanently:** Stop the runner, remove its entry in GitHub Settings > Actions > Runners, then remove the Docker Compose resources and volume explicitly:

```powershell
docker compose -f .github/runner/compose.yml down --volumes
```

This deletes the runner registration and workspace cache, not your source repository. Register again with a new token if you later want to use it.

## References

- [GitHub: adding self-hosted runners](https://docs.github.com/en/actions/hosting-your-own-runners/managing-self-hosted-runners/adding-self-hosted-runners)
- [GitHub: self-hosted runner security](https://docs.github.com/en/actions/reference/security/secure-use)
- [Official runner release 2.337.0](https://github.com/actions/runner/releases/tag/v2.337.0)
- [Tauri v2 Linux prerequisites](https://v2.tauri.app/start/prerequisites/)
