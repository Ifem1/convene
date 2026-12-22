#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/contracts"
cp -R contracts/{foundry.toml,src,fixtures,test} "$tmp/contracts/"
ln -s "$PWD/node_modules" "$tmp/node_modules"
files=(evidence/proofs/chromium/*.proof)
test "${#files[@]}" -eq 29
cp "${files[@]}" "$tmp/contracts/fixtures/"
forge test --root "$tmp/contracts" --match-contract ProtocolForkTest --match-test testIntegratedPortal --fork-url "${BSC_TESTNET_RPC:-https://data-seed-prebsc-1-s1.bnbchain.org:8545}" -vv
