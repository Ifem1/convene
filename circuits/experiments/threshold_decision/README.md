# Threshold comparison experiment — NOT A PROTOCOL VERIFIER

This synthetic Noir program checks three bounded private thresholds and a private 64-bit minimum quote against public synthetic role counts and quote, and requires an exact public true/false decision. It is incomplete by design: no commitment opening, frozen funded inventory, chain/contract/policy/version domain, canonical pass, aggregate verification, ownership, eligibility, nullifier, or settlement relation exists. It does not implement the full uint256 quote model. Do not integrate it with funds or represent it as a private Convene workflow.

## Observed local run

- Noir/Nargo 1.0.0; upstream linux archive SHA-256 `a62f5b44a6db8ca8f0c20f841aa788ea56776e5aaf2ebd672c02dcf397901264`.
- Barretenberg 6.1.0; upstream linux archive SHA-256 `6146d8a9fbe15f6b200397bddd29dde4dc154ae9736be7a4040fb0783ada5ceb`.
- Foundry 1.11.0; Solc 0.8.27; local EVM only. No testnet transaction.
- Six `nargo test` cases passed. One synthetic proof of 7,232 bytes was generated with `--verifier_target evm` and accepted by native verification. A generated Solidity verifier accepted that proof on a local EVM; mutations of the proof and each of the five externally supplied public input words were rejected. See `evidence/noir-proof-experiment-verified-crs.log` and `evidence/noir-evm-experiment.log`. These are single-run functional checks, not security review, performance benchmarks, proof of zero knowledge, or a full mutation suite.
- The generated verifier has `SPDX-License-Identifier: Apache-2.0` and retains its copyright notice; its license is included at `evm/LICENSE-AZTEC`. Verify licensing and versions for any other incorporated component before release.

The first backend attempt could not retrieve setup data over its built-in HTTP client. For this experiment, the first 4 MiB of upstream `g1_compressed.dat` and `g2.dat` were fetched over HTTPS from `https://crs.aztec-cdn.foundation/`, and `BB_VERIFY_CRS=1` instructed the pinned binary to check its embedded setup-data pins. The observed G1 chunk SHA-256 is `fad8203ae1fd103658d4bb33b2b4cf126a28352b5de4684737cff23cc15fb94b`; the G2 file SHA-256 is `01797bfc4de5a96f0e516a9ea4537d18786dc30cb991aca4274c95822b69c32f`. This does not by itself establish ceremony provenance or trust assumptions. Investigate those independently before selecting a backend.

## Reproduce

Use independently verified releases and install them as `nargo`, `bb` and `forge`. `SyntheticProver.toml` contains synthetic values only. Never place real secrets or witnesses in this repository. Generated `target/` and default `Prover.toml` are gitignored.

```sh
nargo test --program-dir circuits/experiments/threshold_decision
nargo execute --program-dir circuits/experiments/threshold_decision --prover-name SyntheticProver
BB_VERIFY_CRS=1 bb prove -b circuits/experiments/threshold_decision/target/threshold_decision_experiment.json -w circuits/experiments/threshold_decision/target/threshold_decision_experiment.gz -c "$CONVENE_CRS_DIR" -o "$CONVENE_PROOF_DIR" --verifier_target evm --write_vk --verify
forge test --root circuits/experiments/threshold_decision/evm --match-contract ExperimentalVerifierTest -vv
```

The EVM test uses the checked-in synthetic proof and verifier, not the newly generated output. Regeneration requires replacing those artifacts together after verifying their provenance. The generated proof is randomized and may not match the saved proof byte for byte. Test gas shown in Foundry includes the test harness and is not a production launch or verifier benchmark.
