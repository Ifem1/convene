#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?set an isolated temp directory}"
out="$RUNNER_TEMP/convene-tools"
mkdir -p "$out"
fetch_release() {
    curl --proto '=https' --proto-redir '=https' -fLsS --retry 2 "$1" -o "$out/release.tar.gz"
    echo "$2  $out/release.tar.gz" | sha256sum --check
    tar -xzf "$out/release.tar.gz" -C "$out" "$3"
}
fetch_release https://github.com/foundry-rs/foundry/releases/download/v1.11.0/foundry_v1.11.0_linux_amd64.tar.gz efd0d8fedb6d8d07c33a66ce3743fe146b63d5f7f673f3e5b77538a0e9088b99 forge
fetch_release https://github.com/noir-lang/noir/releases/download/v1.0.0/noir-x86_64-unknown-linux-gnu.tar.gz a62f5b44a6db8ca8f0c20f841aa788ea56776e5aaf2ebd672c02dcf397901264 ./nargo
fetch_release https://github.com/AztecProtocol/aztec-packages/releases/download/v6.1.0/barretenberg-amd64-linux.tar.gz 6146d8a9fbe15f6b200397bddd29dde4dc154ae9736be7a4040fb0783ada5ceb bb
if [[ -n "${GITHUB_PATH:-}" ]]; then echo "$out" >> "$GITHUB_PATH"; fi
