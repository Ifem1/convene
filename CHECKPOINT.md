# Checkpoint

2026-12-20. Initial checkout had an empty Git repository, no commits, no files, no checkpoint and no remote branches. The provided Markdown PRD was copied verbatim to `PRD.md`.

## Completed

- Established `REPORT.md` as a conservative FR/A acceptance matrix.
- Implemented a synthetic-only, plaintext reference solver and public final-criteria helper. `npm test` passes six Node tests, including exhaustive enumeration of 5,832 three-seat role/threshold cases against an independent subset oracle, an eight-slot cascade, self-count, circular dependencies, arithmetic and validation checks. This is not a privacy proof or complete-inventory check.
- Inspected official Flap example source at commit `29334f689774f6b3a39720b3fc802ab0d6a61718`; notes are in `docs/flap-research.md`. No upstream code was imported.
- Added a read-only chain-97 RPC inspection script and actual output under `evidence/`. No blockchain write occurred.
- Added a basic CI definition for the current tests; it has not been run by GitHub Actions.

## Blockers and next work

The protocol, app, deployment, ZK system and acceptance evidence do not exist. The environment reported no configured secrets or deployment identity; testnet gas and isolated hosting have not been provisioned. The available Portal code observation does not prove the expected ABI, permissions, fees or liquidity floor. The upstream example describes a factory enablement gate; verify actual testnet behavior and obtain required partner enablement through the documented support process if needed. Never bypass it or impersonate a privileged caller outside isolated fork tests.

Next: verify Portal configuration and proxy source against live chain; obtain/pin official dependencies and run actual fork tests; compare proof backends with genuine verifier artifacts, security assumptions, licenses and measurements; design and implement funding, nullifier and private condition relations before any fund-handling contract; independently test frozen inventory linkage and full clearing; implement replacement, successor and atomic launch, recovery, UI, infrastructure, and all PRD verification gates. Provision an independent testnet-only wallet with faucet funds and a dedicated free-tier deployment environment; never use unrelated services. Record every blocker and actual receipt in `REPORT.md` and this checkpoint.


## 2026-12-20 continuation

- Built an original static research preview in `apps/web`, with a local synthetic clearing demonstration backed by the existing reference model. `npm run build` produces `dist`; no deposits, proofs, wallet connections or launch capability are implemented. Fonts are self-hosted with license text.
- `node scripts/test-web.cjs` passed local desktop and 390px mobile interactions, confirmed no browser requests outside the intercepted local origin and produced `evidence/video/synthetic-preview.webm` (approximately seven seconds), plus screenshots. It requires independently installed Playwright/Chromium and does not represent an end-to-end protocol journey. The existing six `npm test` tests continue to pass.
- Created an isolated Vercel project and deployed the labeled static preview; deployment ID and access limitations are in `docs/infrastructure.md`. The Vercel connector fetched the expected page successfully. Cloudflare was inspected read-only; no Convene Worker or D1 database existed and none was created. No unrelated resources were modified.
- Added `docs/proof-backend-research.md`; no backend has been selected, benchmarked, installed or implemented. No testnet keys, onchain writes, private proofs or secure handover package exist. The wallet handover requires durable restricted storage; no sensitive values were generated or exposed.

All PRD acceptance criteria remain open. Continue by implementing and evaluating actual private proof candidates and authenticated funded-inventory linkage, Flap fork tests and factory permission investigation, followed by the remaining workflows and evidence. Do not use the static demonstration to authorize settlement or as proof of privacy.

Further Flap source lookup: Sourcify's full- and partial-match metadata paths for the observed implementation on chain 97 returned 404; BscScan's address page returned a 403 challenge. Source verification remains unresolved; see `docs/flap-research.md`.

## 2026-12-21 continuation

- At that checkpoint, `PRD.md` was retained while awaiting clarification on the December 21 attachment. The user has since selected the new PRD; see the continuation below.
- Added `services/indexer/src/canonical-chain.js`, an isolated chain-97 public-log reconciliation library, and five synthetic tests covering batch idempotence, fork rollback, stale/gapped input, input copying and confirmation reversal. All 11 `npm test` tests pass. This is not an RPC ingest service, persistent indexer, verified chain finality or privacy audit.
- Added repository governance documents `ARCHITECTURE.md`, `PRIVACY.md`, `SECURITY.md`, `DECISIONS.md`, `RESEARCH.md`, and `DEPLOYMENT.md`; `REPORT.md` now lists each acceptance ID independently. All full protocol gates remain open.
- Installed a checksum-verified Foundry v1.11.0 binary outside the repository, initialized official Flap example submodules and ran official BSC Testnet fork tests. Six passed and two failed; details and the failed-test trace are in `docs/flap-research.md` and `evidence/flap-fork-*.log`. Fork tests use synthetic funds and admin impersonation. They do not prove real testnet launch, partner approval, or complete integration. The factory gate behavior differs from the example's expectation and needs further investigation.
- Follow-up fork-only factory gate experiment at blocks 149840579 and 149840672 observed a disabled factory and a paused creation gate yet successful launcher creation and synthetic launch; the explicit-origin run produced the same observation. Source and logs are under `adapters/flap/experiments/` and `evidence/flap-factory-gate-*`. The cause and real permissions remain unverified; no blockchain write occurred.


## 2026-12-21: canonical specification and proof experiment

- At the user's direction, replaced `PRD.md` with the December 21 attachment (SHA-256 `5e48e60eae896bb30590f8ccc5e22badb0db8b30d87b478e3e20f8efc7dc61ab`) and archived the previous version. Added A08a–A08c to `REPORT.md`; no full acceptance gate is marked verified.
- Added a local Web Crypto opaque-byte backup component and four synthetic tests. It is not integrated into actual notes, browser recovery or funding.
- Added a deliberately incomplete synthetic Noir comparison experiment under `circuits/experiments/threshold_decision`. Nargo 1.0.0 passed six local constraint tests. Barretenberg 6.1.0 produced a synthetic proof that verified natively; its generated verifier accepted it on a local EVM and rejected a changed proof and each changed public field. Exact source, proof artifacts, licenses, setup-data pins, logs and reproduction details are in the experiment README and `evidence/noir-*`. The first proof attempt failed because the backend's built-in HTTP setup-data retrieval could not connect; a subsequent HTTPS fetch with the backend's integrity checking succeeded.
- The experimental relation lacks commitment opening, canonical inventory, domains, replay protection and full quote range; it cannot be used to protect assets or count as the PRD's cryptographic clearing. No backend has been selected for the protocol. No testnet writes or wallet keys were created.

- Extended the synthetic reference solver tests with the eight-removal, 36-decision worst case and 300 seeded quote-aware cohorts compared to an independent exhaustive subset oracle, including reversed input order. These do not constitute proof or gas benchmarks. All 17 Node tests pass.
- `node scripts/test-backup-browser.cjs` passed synthetic Chromium/Node encrypted-envelope interoperability in both directions with intercepted local assets. This does not exercise a real note or recovery workflow.

## 2026-12-21 — proof-bound pilot

- Added six Noir relations, client-side commitments and encrypted structured notes, generated verifiers and a Solidity pilot with Portal-only factory, fixed-unit enrollment, replacement, canonical clearing, claims, refunds and disclosure. See `circuits/protocol`, `contracts/src` and `packages/sdk/src/notes.js`. These are review candidates. Never fund a deployment based solely on local tests.
- `scripts/prove-fixtures.js` produced 101 native-verified synthetic proof fixtures, including 36 worst-case decisions. Local EVM verifier mutation suite passed for all six relations. Synthetic benchmarks include process startup and native verification. No browser proof or live transaction implied.
- Read-only Portal observation at 149850774. The public endpoint returned missing trie node on a subsequent historical fork request. Current-head fork verification is in progress.

- Current-head chain-97 fork (Foundry cache 149850970) passed 4/4 tests including the real Portal registration, full integrated synthetic launch, all claims, replacement refund, unspent reclaim, disclosure, cascade, 36 decisions and withheld-proof cancellation. See `evidence/flap-convene-149850970.log`. No administrator impersonation or Portal reconfiguration. Synthetic actors, balances, future timestamps and no public writes. Live deployment gates remain open.

## 2026-12-21 — studio, recovery and partner checks

- First local commit `4fccaff429b3d67fce9c0d066cb8f797cf3c2b1e`. Deployed the isolated synthetic proof studio at https://convene-research-preview.vercel.app/studio.html (Vercel `dpl_6LhevptmNQh6CjCsMrytTCFHbF1Q`). READY, HTTP 200 and 25/25 static files matched via `scripts/verify-site.py`. The site does not submit transactions. A browser verified all four sets of saved records, generated a fresh proof locally, and restored an encrypted synthetic note in a new context. Continuous proof-check recording in `evidence/video/fork-proof-checks.webm`. Local Solidity accepted the browser result. 30 Chromium trials include the initial cold load.
- 25 independent disposable synthetic wallets generated with `scripts/role-vault.js` outside Git under restricted temporary encrypted custody. The local age identity shares the machine. This is not independent custody or completed handover. Do not print, move into source, or fund these keys without owner recovery. Requested an age public recipient and authorized testnet gas. Observed deployer 0x1D3e74FB0E098070270B5a975F80Cce0e5AEd9BE balance zero. No live transaction. Official faucet's mainnet prerequisite is incompatible with a new Testnet-only wallet.
- Added legacy token and trustee allowlisting, direct use of official LauncherFactoryBase, encrypted same-terms transfer, public snapshot reader and unsigned recovery tool. Nine protocol fork tests passed at cached head 149852905 with factory base and synthetic balances. Local WASM reclaim proof and ABI round trip passed. Live address pins, complete RPC/CLI integration, secure operator infrastructure, actual pilot launch and user validation are outstanding. Additional minimum-liquidity fork experiments underway.

## Live testnet deployment continuation

- The user supplied 0.2 tBNB to the isolated deployer. On chain 97, 21 simulated contract creations were broadcast and confirmed, including the pilot factory, hasher and six proof verifiers. Receipts, block hashes and runtime hashes are in `evidence/deployments/testnet-contracts.json`. Factory `0x64B191D795A252cCffDaDBEA29A2F48e131281AD` was deployed in transaction `0xab7ba1846135f2f2d1633f02ee7fd44d37e6f4eeb9e9b5de33cbd98f869168c9` at block 149927479. `evidence/deployments/testnet-configuration.json` records the verified configuration. The legacy asset is WBNB as a synthetic test asset, not an assertion of community authority.
- Each of the six deployed verifiers accepted its synthetic proof through a read-only Testnet call and rejected a modified public input. See `evidence/deployments/testnet-verifier-calls.json`. No launcher, deposits, settlement or claims were sent on Testnet. Explorer source verification and full deployment configuration checks remain open.
- At the previously tested 50% pool allocation, actual Flap liquidity required 2.5 tBNB on the fork. The funded wallet balance is insufficient for that journey. Requested an additional 2.5 tBNB and an age public recipient for owner handover. Continue independent workflow engineering and prepare live proof inputs while awaiting those external dependencies.
- Updated the isolated studio to reflect that factory and verifiers exist while launcher and deposits do not. Vercel deployment `dpl_AaPtQvrygLHkNbpdRNw6LrWibmTK` reached READY and the public file hashes were checked. The 29-proof browser journey was restarted but remained unfinished after more than two minutes and was interrupted. Do not count it as a pass. The previously recorded individual browser proof and fork runs remain valid.
