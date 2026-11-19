#!/usr/bin/env bash
# Native macOS GitHub Actions runner for EddyCraft packaging, NOT Docker/WSL.
# First use:  bash scripts/setup-macos-runner.sh install
# Later:      bash scripts/setup-macos-runner.sh start
# Check:      bash scripts/setup-macos-runner.sh status
# Stop:       bash scripts/setup-macos-runner.sh stop
# Creates a per-user launchd LaunchAgent, managed by GitHub's svc.sh.
set -Eeuo pipefail

action="${1:-install}"
case "$action" in
  install|start|stop|status) ;;
  *) echo 'Usage: bash scripts/setup-macos-runner.sh [install|start|stop|status]' >&2; exit 2 ;;
esac

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo 'This runner must run natively on macOS, not inside Docker.' >&2
  exit 1
fi

repo='tricko3D/protocad'
runner_url="https://github.com/$repo"
runner_label='eddycraft-macos'
runner_dir="${EDDYCRAFT_RUNNER_DIR:-$HOME/actions-runner-eddycraft-macos}"
host_name=$(hostname -s | tr -cd 'a-zA-Z0-9-')
runner_name="eddycraft-macos-$host_name"

case "$action" in
  start|stop|status)
    if [[ ! -f "$runner_dir/.runner" || ! -x "$runner_dir/svc.sh" ]]; then
      echo "No configured macOS runner at $runner_dir. Run install first." >&2
      exit 1
    fi
    cd "$runner_dir"
    exec ./svc.sh "$action"
    ;;
esac

if [[ -f "$runner_dir/.runner" ]]; then
  echo "Runner is already registered at $runner_dir."
  cd "$runner_dir"
  ./svc.sh status
  exit 0
fi

for tool in curl tar node git shasum; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Missing $tool. Install Xcode Command Line Tools and Node.js before provisioning." >&2
    exit 1
  fi
done
if ! xcode-select -p >/dev/null 2>&1; then
  echo 'Install Xcode Command Line Tools: xcode-select --install' >&2
  exit 1
fi

case "$(uname -m)" in
  arm64) arch=arm64 ;;
  x86_64) arch=x64 ;;
  *) echo "Unsupported Mac CPU architecture: $(uname -m)" >&2; exit 1 ;;
esac

mkdir -p "$runner_dir"
metadata_file=$(mktemp)
archive_file=$(mktemp)
trap 'rm -f "$metadata_file" "$archive_file"' EXIT
curl -fsSL --retry 3 -H 'Accept: application/vnd.github+json' \
  -H 'User-Agent: EddyCraft-native-runner-setup' \
  'https://api.github.com/repos/actions/runner/releases/latest' -o "$metadata_file"

version=$(node - "$metadata_file" <<'NODE'
const fs = require('node:fs');
const release = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
if (!/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(release.tag_name)) process.exit(2);
console.log(release.tag_name.slice(1));
NODE
)
archive_name="actions-runner-osx-$arch-$version.tar.gz"
asset_info=$(node - "$metadata_file" "$archive_name" <<'NODE'
const fs = require('node:fs');
const release = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const asset = release.assets.find(item => item.name === process.argv[3]);
if (!asset || !asset.browser_download_url) process.exit(2);
console.log(asset.browser_download_url);
console.log(asset.digest || '');
NODE
)
download_url=$(printf '%s\n' "$asset_info" | head -n 1)
digest=$(printf '%s\n' "$asset_info" | tail -n 1)

echo "Downloading official macOS/$arch runner $version..."
curl -fL --retry 3 "$download_url" -o "$archive_file"
case "$digest" in
  sha256:*)
    expected=$(printf '%s' "$digest" | cut -c8-)
    actual=$(shasum -a 256 "$archive_file" | awk '{print $1}')
    if [[ "$actual" != "$expected" ]]; then
      echo 'Runner archive SHA-256 mismatch.' >&2
      exit 1
    fi ;;
  *) echo 'Warning: GitHub did not provide an asset SHA-256 digest.' >&2 ;;
esac
tar -xzf "$archive_file" -C "$runner_dir"
if [[ ! -x "$runner_dir/config.sh" ]]; then
  echo 'Runner archive did not contain config.sh.' >&2
  exit 1
fi

token=''
if command -v gh >/dev/null 2>&1; then
  token=$(gh api -X POST "repos/$repo/actions/runners/registration-token" --jq .token 2>/dev/null || true)
fi
if [[ -z "$token" ]]; then
  echo "Open $runner_url/settings/actions/runners/new"
  echo 'Choose macOS and copy ONLY the one-hour registration token.'
  printf 'One-time runner registration token (hidden): '
  read -r -s token
  printf '\n'
fi
if [[ -z "$token" ]]; then
  echo 'Registration token is empty.' >&2
  exit 1
fi

cd "$runner_dir"
echo "Registering $runner_name with label $runner_label..."
./config.sh --unattended --url "$runner_url" --token "$token" \
  --name "$runner_name" --labels "$runner_label" --work '_work'
unset token

# launchd runs as this macOS user. Avoid sudo: the runner must have access to
# that user's Rust and Xcode toolchains when executing the build.
./svc.sh install
./svc.sh start
./svc.sh status
echo "macOS runner registered at $runner_dir; it starts at user login."
