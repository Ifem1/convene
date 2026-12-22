# Pilot measurements

Synthetic trials on the workspace's Intel Xeon Platinum 8573C, two CPU quota, 8 GiB cgroup, Node 24.22.3. Percentiles below use nearest rank. Raw inputs and harnesses are in `scripts/prove-fixtures.js`, `scripts/test-proof-browser.cjs`, `contracts/test/Protocol.t.sol` and `evidence/proofs`. All timings are local measurements. No consumer-hardware or real chain throughput claims.

| Relation | n | Public words | Proof bytes | Native p50 / p95 ms | Local EVM verifier call gas |
|---|---:|---:|---:|---:|---:|
| Enrollment | 23 | 13 | 7,616 | 534 / 739 | 2,292,584 |
| Decision | 57 | 16 | 7,232 | 373 / 488 | 2,243,732 |
| Redemption | 18 | 10 | 7,232 | 416 / 481 | 2,241,762 |
| Consent | 1 | 13 | 7,232 | 1,663 single | 2,235,345 |
| Unused reclaim | 1 | 9 | 7,232 | 691 single | 2,237,453 |
| Disclosure | 1 | 8 | 7,232 | 413 single | 2,241,602 |

The native columns include witness file write, CLI startup, proving and native verification. JS witness timing is separate. The primary run comprised 101 proofs and 166 expected witness rejections. Later economics and exit fixtures are separate. Browser decision worker in Chromium 156.0.8078.79 used one cold and 29 subsequent trials in the same worker. Cold was 7,852 ms. Overall nearest-rank median was 508 ms and p95 was 715 ms. This includes local intercepted assets, worker loading as needed, proving and verification. Real mobile CPU, network, reliability and p95 for other actions remain unmeasured.

The 36-decision worst case on fork 149851150 consumed 90,291,644 gas in instrumented submitDecision calls summed across the trace. Per-call p50 was 2,485,993, p95 2,511,439 and maximum 3,178,877 including cancellation. The integrated launch call measured 5,290,820 gas. These are gasleft deltas within a single Foundry test harness with warm state and no transaction intrinsic fees. They are not receipts or one feasible atomic transaction for all passes. At most eight rounds of online participation are needed per surviving holder. The pilot does not aggregate decisions. The independent factory deployment simulation comprised 21 creations, zero receipts, and estimated 70,334,317 gas across them. The fee suggestion in that run is not a reliable funding quote.

Remaining targets include 30 trials per path, mobile hardware, 16/32 slot scaling, hosted feedback latency, independent usability, per-transaction gas and confirmation measurements, relay quotas and incident/recovery cost. No claims of production capacity or demand.

A separate 99% pool allocation with eight seats and a 10,000-token reserve was checked against the real Portal code on a chain-97 fork at block 149942358. The 1.262626262626262630 tBNB accepted quote and 1.262626262626262625 tBNB rejection are recorded in `evidence/flap-economics-lean.log`. This measures the pool floor at the observed configuration. The fixture prefunded two additional native notes and three WBNB units, so its peak funds and gas are higher. These values can change with Flap configuration.

The `micro` fork fixture at block 149942851 used six equal native deposits including a replacement and three 0.001 WBNB legacy deposits. It verified all eight claims and the previous owner's native refund after the launch. The peak synthetic collateral was 1.518151515151515156 tBNB equivalent, before gas. The excess native unit was refunded to the departing owner after activation. See `evidence/flap-economics-micro.log` and the test source. The live pool floor and gas can change.

The latest low-liquidity fixture also executes eight allocation claims and the previous owner's refund with actual token and native balance checks. No unused native note is included in this fixture. It verifies a reduced capital requirement only for this synthetic policy, not for every policy or future Portal configuration.

## Six browser proof paths

A subsequent local run used headless Chromium 156.0.8078.79 on the same Xeon model, with a two-CPU quota and 8 GiB memory limit. `node scripts/benchmark-browser-paths.cjs` generated and locally verified one cold enrollment warm-up and 30 measured proofs for each of the six relations. The round-robin timings include local witness generation, proving, verification and worker messaging. The cold warm-up was 5,816 ms. All 180 measured attempts completed without a recorded error; raw samples and environment details are in `evidence/proofs/browser-paths.json`, with the run log in `evidence/browser-paths.log`.

| Relation | Samples | Median ms | p95 ms | Maximum ms | Proof bytes |
|---|---:|---:|---:|---:|---:|
| Enrollment | 30 | 607 | 675 | 1,009 | 7,616 |
| Replacement consent | 30 | 344 | 394 | 413 | 7,232 |
| Clearing decision | 30 | 356 | 417 | 440 | 7,232 |
| Allocation/refund redemption | 30 | 445 | 538 | 612 | 7,232 |
| Unenrolled refund | 30 | 437 | 501 | 586 | 7,232 |
| Selective disclosure | 30 | 432 | 499 | 500 | 7,232 |

Enrollment and decision cycle through eight synthetic statements each; the other four paths vary one public field per sample. These are repeated measurements on one machine and one warmed worker, not 30 independent people, real mobile-device measurements, network latency or live transaction times. Nearest-rank percentiles are descriptive for this run. The proof code was built from base commit `15dc569`; the benchmark harness was a new uncommitted file during the run and is now included for reproduction. No submitted transaction, balance or user feedback is implied.
