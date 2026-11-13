# On-demand Linux/x64 verification runner for Protobo p9.
# The runner runs as an unprivileged user. No Docker daemon or host socket is included.
FROM node:24-bookworm

ARG DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      build-essential ca-certificates curl file git jq \
      libayatana-appindicator3-dev librsvg2-dev \
      libssl-dev libwebkit2gtk-4.1-dev libxdo-dev \
      patchelf pkg-config python3 tar unzip \
 && rm -rf /var/lib/apt/lists/*

RUN useradd --uid 10001 --create-home --shell /bin/bash runner \
 && mkdir -p /opt/actions-runner \
 && chown -R runner:runner /opt/actions-runner

USER runner
ENV CARGO_HOME=/home/runner/.cargo
ENV RUSTUP_HOME=/home/runner/.rustup
ENV PATH=/home/runner/.cargo/bin:$PATH
ENV RUNNER_MANUALLY_TRAP_SIG=1
ENV ACTIONS_RUNNER_PRINT_LOG_TO_STDOUT=1

# Rust is required for routing-core tests and Tauri Rust unit tests.
RUN curl --fail --silent --show-error --location https://sh.rustup.rs \
 | sh -s -- -y --profile minimal --default-toolchain stable --no-modify-path

# Official release with pinned, verified tarball checksum.
ARG RUNNER_VERSION=2.337.0
ARG RUNNER_SHA256=70920811a4f8ad4328818682bca5c6469c1c942fab52448868071d0063816613
WORKDIR /opt/actions-runner
RUN curl --fail --silent --show-error --location --retry 3 \
      --output /tmp/actions-runner.tar.gz \
      "https://github.com/actions/runner/releases/download/v$RUNNER_VERSION/actions-runner-linux-x64-$RUNNER_VERSION.tar.gz" \
 && echo "$RUNNER_SHA256  /tmp/actions-runner.tar.gz" | sha256sum --check \
 && tar -xzf /tmp/actions-runner.tar.gz \
 && rm /tmp/actions-runner.tar.gz

# Even if Git is configured to check out CRLF files on Windows, the
# Linux shebang and bash script must use LF. Normalize in the image as a
# second line of defence, independent of checkout settings.
USER root
COPY --chmod=0755 .github/runner/entrypoint.sh /usr/local/bin/protobo-runner
RUN sed -i 's/\r$//' /usr/local/bin/protobo-runner \
 && chmod 0755 /usr/local/bin/protobo-runner
USER runner
ENTRYPOINT ["/usr/local/bin/protobo-runner"]
