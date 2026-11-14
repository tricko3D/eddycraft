#!/usr/bin/env bash
set -Eeuo pipefail

cd /opt/actions-runner

: "${RUNNER_REPO_URL:?Runner repository URL was not configured}"
: "${RUNNER_NAME:?Runner name was not configured}"
: "${RUNNER_LABEL:?Runner label was not configured}"

if [[ ! -f .runner ]]; then
  if [[ -z "${RUNNER_TOKEN:-}" ]]; then
    echo "This runner has not been registered yet." >&2
    echo "Run the setup script from docs/phase9/docker-runner.md to register once." >&2
    exit 2
  fi

  echo "Registering the runner with GitHub..."
  ./config.sh --unattended \
    --url "$RUNNER_REPO_URL" \
    --token "$RUNNER_TOKEN" \
    --name "$RUNNER_NAME" \
    --labels "$RUNNER_LABEL" \
    --work "_work" \
    --replace
fi

# Keep the one-hour registration token out of the workflow job's environment.
unset RUNNER_TOKEN
# Mac setup registers in a disposable container before starting the service.
if [[ "${1:-}" == register ]]; then exit 0; fi
echo "Starting Protobo p9 runner. Use Ctrl+C to stop."
exec ./run.sh
