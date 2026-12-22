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
