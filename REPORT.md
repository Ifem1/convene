# Requirement-to-evidence matrix

The integrated evidence is from a local chain-97 fork with public synthetic vectors, simulated actors, balances and time. The factory, hasher and six verifiers are deployed on chain 97, with confirmed receipts and synthetic verifier calls under `evidence/deployments/`. Two synthetic launchers were registered, cancelled and refunded on Testnet; one exercised enrollment, replacement and a withheld clearing proof. No token-launch transaction has been broadcast. No full acceptance gate is VERIFIED. PARTIAL indicates testable implementation with open work. BLOCKED indicates an external dependency on the actual acceptance gate. The column on the right records work still required. See [reproduction](DEPLOYMENT.md) for commands.

| ID | Status | Implementation and verification | Gap |
|---|---|---|---|
| FR-01 | PARTIAL | `ConveneFactory.sol`, `Partner.sol`, `apps/web/studio.html`, ProtocolForkTest and EconomicsForkTest | Broader policy configuration, integrated live wallet UX, independent review and successful token launch |
| FR-02 | PARTIAL | `enroll`, `common`, Convene.deposit and enroll, SDK notes and protocol, testEnrollmentAndCutoffRaces | Issuer distribution and live browser issuance review, production relay and independent review |
| FR-03 | PARTIAL | `decision`, `common::terms`, studio worker, testBrowserProof, SDK tests | Live seat binding in the app, complete inference and browser review |
| FR-04 | PARTIAL | `consent`, Convene.substitute, SDK transfer, testIntegratedPortal, testEnrollmentAndCutoffRaces | Live browser exchange, more race permutations and independent signers |
| FR-05 | PARTIAL | Factory pins legacy address, code hash and trustee. Convene.attestLegacy, deposit, executeLaunch. testCreatorCannotSwapLegacyOrBypassPortal | WBNB is the synthetic legacy asset. External authority evidence, independent holders and deployed successor missing |
| FR-06 | PARTIAL | Convene.freeze, submitDecision, _advance. testAll36Decisions, testCascade, testSnapshotAndRedirection | Independent reconnect, additional circuit differentials and live liveness |
| FR-07 | PARTIAL | Partner.launch, initializeDistribution, testIntegratedPortal and testPortalRevertPreservesRefunds | Live deployment, configuration and launch receipts |
| FR-08 | PARTIAL | `redeem`, Convene._finish and _pay. _redeemAll checks payout and replay; recovery shows a conservative public class-size upper bound | Live claims, app recipient consent, relayer and class analysis |
| FR-09 | PARTIAL | `reclaim`, cancelExpired, SDK backups, ops/recover.js, testWithheldProofCancelAll and testPausePreservesExits | Enrolled-seat recovery and outage testing; [live unenrolled and enrolled-note refunds](evidence/deployments/testnet-replacement-abort-verified.json) used synthetic actors |
| FR-10 | PARTIAL | `disclose`, verifyDisclosure and SDK disclose. testIntegratedPortal accepts matching challenge and rejects a different one | Client consent/export UX and relying party single-use challenge management |
| A01 | BLOCKED | [Factory and fork launch](evidence/flap-convene-149852905.log), [live cancellation receipt](evidence/deployments/testnet-cancellation-verified.json), [economics](evidence/flap-economics-149853012.log), [reduced allocation and claims](evidence/flap-economics-micro.log) | No actual token or pool launch receipt |
| A02 | PARTIAL | 5,832 exhaustive and 300 seeded synthetic cases in policy tests. Proof-driven fork checks compare SDK reference traces with contract transitions including 36 decisions | Extend full Solidity/circuit differential beyond saved vectors |
| A03 | PARTIAL | testEnrollmentAndCutoffRaces, testCreatorCannotSwapLegacyOrBypassPortal, scripts/prove-fixtures.js negative witnesses | Broader asset, credential abuse and issuer review |
| A04 | PARTIAL | Two orderings of cutoff and substitution, failed consent rollback, owner rotation and duplicate rejection. SDK tests reject old claims | Concurrent competing successors and independent counterparties; [live replacement and cancellation](evidence/deployments/testnet-replacement-abort-verified.json) used same-host synthetic actors |
| A05 | PARTIAL | Three equal WBNB deposits, reserve check and claims to separate addresses, cancellation principal returned | Same host controls all synthetic actors. Independent migration, identity correlation study absent |
| A06 | BLOCKED | Full local success, cascade, missing decision and Portal salt conflict exercised in contracts/test/Protocol.t.sol | Actual funded integrated Testnet run |
| A07 | PARTIAL | Principal, locked balances, supply, reserve, V2 pair reserves, per-recipient deltas and terminal replay checks in fork tests | Stateful fuzzing, malicious token and callback coverage, real deltas |
| A08 | PARTIAL | [Browser requests](evidence/studio.json), [ABI](circuits/protocol/public-inputs.json), [privacy analysis](PRIVACY.md) | Full storage, traffic, production operator logs, inference and collusion review |
| A08a | PARTIAL | [EVM proof mutations](evidence/proofs/browser-evm.log), SDK ABI gate, testSnapshotAndRedirection, redeem and reclaim marker checks | Independent circuit and application review including export and noncanonical input coverage |
| A08b | PARTIAL | [36 verified decisions and withheld proof](evidence/flap-convene-149851150.log), [raw times](evidence/proofs/synthetic-benchmarks.json) | Relay quotas, reconnect and real block latency, availability across clients |
| A08c | BLOCKED | [Visibility matrix](PRIVACY.md), local browser inspection | Independent protected-flow and low-privacy reproduction; public class counts do not measure anonymity |
| A09 | PARTIAL | Persistent public indexer with restart/reorg tests, relay ambiguous-nonce recovery tests, clean-context restoration, direct recovery screen, and [WASM recovery](evidence/proofs/local-recovery.log) | Live independent transport and crash/retry recovery, including resolving uncertain relay broadcasts |
| A10 | BLOCKED | Desktop and mobile automated studio checks and screenshots in evidence | Complete application, five independent testers, comprehension results |
| A11 | PARTIAL | Pinned packages, [npm SBOM](evidence/deployments/npm.cdx.json), setup hashes, deployment dry run, CI definition | Independent reproduction, deployment manifests for live contracts, full license review |
| A12 | PARTIAL | [Live studio](https://convene-research-preview.vercel.app/studio.html), [continuous proof verification](evidence/video/fork-proof-checks.webm) | Three-minute actual Testnet pitch, X introduction, licensing review and authorized submission |

## Evidence boundaries

- The first six model tests and archived PRD remain in Git. The original threshold experiment and Flap gate discrepancy logs remain historical evidence.
- All paths above refer to the current source or saved synthetic runs. The proof studio verifies each proof separately. The Solidity tests enforce ordering and asset conservation. The separate live receipt files establish only the specific on-chain behavior they record.
- No partner approval, user study, independent audit, verified distinct participants, commercial demand or network anonymity has been established. A public relay, comprehensive live transaction-bearing web workflows and independent account operation remain incomplete.
