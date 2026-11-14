#!/usr/bin/env bash
# macOS (including its system Bash 3.2) and Linux, with Docker running.
set -Eeuo pipefail

runner_action=${1:-start}
case "$runner_action" in
  start|stop|status) ;;
  *) echo 'Usage: bash scripts/p9-runner.sh [start|stop|status]' >&2; exit 2 ;;
esac
runner_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
if ! command -v docker >/dev/null 2>&1; then
  echo 'Docker was not found. Install and start Docker Desktop first.' >&2
  exit 1
fi
if ! runner_arch=$(docker info --format '{{.Architecture}}'); then
  echo 'Docker is not running. Start Docker Desktop first.' >&2
  exit 1
fi
case "$runner_arch" in
  aarch64|arm64) runner_arch=arm64; github_arch=ARM64 ;;
  x86_64|amd64) runner_arch=amd64; github_arch=x64 ;;
  *) echo "Unsupported Docker architecture: $runner_arch" >&2; exit 1 ;;
esac
export PROTOBO_RUNNER_PLATFORM="linux/$runner_arch"
export PROTOBO_RUNNER_IMAGE_TAG="mac-$runner_arch"
runner_host=$(hostname -s | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9-')
export PROTOBO_RUNNER_NAME="protobo-p9-mac-${runner_host:-local}-$runner_arch"
# Separate project/volume from the Windows runner, and from other architectures.
compose=(docker compose -p "protobo-p9-ci-mac-$runner_arch" -f "$runner_root/.github/runner/compose.yml")
case "$runner_action" in
  stop) "${compose[@]}" stop runner; exit ;;
  status) "${compose[@]}" ps --all runner; exit ;;
esac

echo "Building the Linux/$runner_arch verification image (cached on later starts)..."
"${compose[@]}" build runner
runner_probe=0
"${compose[@]}" run --rm --no-deps --entrypoint /bin/sh runner -c 'test -f /opt/actions-runner/.runner' || runner_probe=$?
case "$runner_probe" in
  0) echo 'Existing registration found.' ;;
  1)
    echo 'First-time registration is required.'
    echo 'Open https://github.com/tricko3D/protocad/settings/actions/runners/new'
    echo "Choose Linux/$github_arch and copy ONLY the token from the config.sh command."
    echo 'Paste it here, not in chat. Input is hidden.'
    trap 'unset RUNNER_TOKEN' EXIT
    read -r -s -p 'One-time registration token: ' RUNNER_TOKEN
    printf '\n'
    if [[ -z "${RUNNER_TOKEN//[[:space:]]/}" ]]; then
      echo 'Registration token is empty.' >&2
      exit 1
    fi
    export RUNNER_TOKEN
    # Pass the variable name only, never its value in argv.
    "${compose[@]}" run --rm --no-deps -e RUNNER_TOKEN runner register
    unset RUNNER_TOKEN
    trap - EXIT
    ;;
  *) echo "Registration check failed (Docker exit $runner_probe)." >&2; exit "$runner_probe" ;;
esac

echo 'Starting the runner. Keep this terminal open; Ctrl+C stops it.'
exec "${compose[@]}" up runner
