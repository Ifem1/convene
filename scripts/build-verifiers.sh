#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${CONVENE_CRS_DIR:?Set to pinned CRS directory}"
export BB_VERIFY_CRS=1
for p in decision enroll consent redeem reclaim disclose; do
  d=circuits/protocol/$p
  nargo compile --program-dir "$d"
  bb write_vk -b "$d/target/$p.json" -c "$CONVENE_CRS_DIR" --verifier_target evm -o "$d/target"
  bb write_solidity_verifier -k "$d/target/vk" --verifier_target evm -o "contracts/src/generated/$p.sol"
  mkdir -p evidence/proofs/$p
  cp "$d/target/vk" "$d/target/vk_hash" evidence/proofs/$p/
done
