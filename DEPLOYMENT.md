# Reproduction and operations

## Environment

Use Linux x86-64, Node 24.22.3, npm, curl, Python 3, Chromium, Playwright 1.62.1, Foundry 1.11.0 and Solidity 0.8.27 for the pilot. The upstream examples used 0.8.26. Noir 1.0.0 and Barretenberg 6.1.0 are needed to regenerate keys. `scripts/ci-tools.sh` downloads explicit GitHub releases and checks their SHA-256 before extraction to a fresh RUNNER_TEMP. The observed solc 0.8.27 executable SHA-256 was `b9977d500c17cba6f0032ca939ef98c4decf6363f19f386d05fb02f708115264`. Compare independent upstream checksums before deployment. Check the npm lockfile, third-party licenses, [SBOM](evidence/deployments/npm.cdx.json), generated verifier license, [source pins](evidence/deployments/flap-source.sha256) and security notes.

```sh
npm ci --ignore-scripts
npm test
npm run build
sha256sum --check evidence/deployments/flap-source.sha256
export CONVENE_CRS_DIR="$(mktemp -d)"
cp dist/g1.bin "$CONVENE_CRS_DIR/bn254_g1_compressed.dat"
cp dist/g2.bin "$CONVENE_CRS_DIR/bn254_g2.dat"
bash scripts/build-verifiers.sh
git diff --exit-code -- contracts/src/generated evidence/proofs
npm run build
nargo test --program-dir circuits/experiments/threshold_decision
forge test --root circuits/experiments/threshold_decision/evm -vv
node scripts/test-local-prover.js
node scripts/privacy-check.js
```

Building the web bundle from a clean checkout uses the pinned ABI/ACIR and verification keys. With Nargo artifacts present the build compares their ABI and bytecode. Native fixtures are randomized. To regenerate use **a separate checkout** and run `node scripts/prove-fixtures.js` with no argument, then again with each of `floor`, `below` and `exits`. Regeneration changes serialized proofs and benchmark timings. Never supply real witnesses. Only synthetic public vectors are accepted by this generator.

## Browser and contract verification

```sh
npx --no-install playwright install chromium
export CHROMIUM_PATH="$(node -p "require('playwright').chromium.executablePath()")"
node scripts/test-backup-browser.cjs
TRIALS=30 node scripts/test-proof-browser.cjs
node scripts/test-studio.cjs
node scripts/test-browser-journey.cjs
forge test --root contracts --match-contract VerifierTest --fuzz-runs 256 -vv
export BSC_TESTNET_RPC=https://data-seed-prebsc-1-s1.bnbchain.org:8545
python3 scripts/inspect-flap-testnet.py
forge test --root contracts --fork-url "$BSC_TESTNET_RPC" --match-contract '.*ForkTest' -vv
bash scripts/browser-fork.sh
python3 scripts/verify-site.py
```

The browser tests write evidence files and can change the browser fixture proof. Run in a disposable checkout. The site hash check expects the original committed native fixtures. The fork tests select a current head. To replay a specific historical run add `--fork-block-number` with its recorded block on a chain-97 archive provider. The public endpoint pruned an earlier block. All funding, deployment and time changes in these tests are ephemeral. They are not explorer evidence.

## Isolated services

The static client uses the existing isolated Vercel project. See [infrastructure](docs/infrastructure.md) for the deployment and [file digests](evidence/deployments/studio-files.json). Publish only the contents of `dist`. Never upload a workspace archive. To roll back, select an earlier verified deployment on that project. Keep older verification artifacts available for outstanding obligations. No successful live token settlement or deployed gas sponsor has been verified.

`services/relay/src/relay.js` is a single-process Node SQLite component. A dedicated signer and known chain-97 launcher pins, bounded gas budget and private database path are required. It accepts only exact signed, proof-bearing calldata. It preflights using estimateGas, stores a hash before dispatch and reconciles independently by transaction hash. Restart with the same ledger. Never silently change the recipient, retry an ambiguous send with another nonce or share the signer. The host must implement endpoint controls, enforce ingress size limits, avoid raw request logging and invoke cleanup. Only confirmed and reverted records are removed after 24 hours; unknown, pending and orphaned records are retained to prevent accidental nonce reuse. For an unknown broadcast, a client can resubmit its identical signed envelope before its expiry. The relay rebuilds the original transaction from its persisted nonce and public gas parameters and broadcasts only if its hash exactly matches the recorded hash. Retries are limited to three, at least ten seconds apart. The relay never stores the envelope, calldata, proof or signed transaction. If the original envelope is unavailable or expired, retries are exhausted, the signer cannot reproduce the same signature, or an older record lacks the required parameters, the operation can remain unknown and block the signer; independent reconciliation and direct permissionless submission remain necessary. Any row migrated from an older ledger has no recorded nonce and blocks new operations until independently resolved. The ledger binds to its dedicated public signer and refuses a different signer. A pre-existing unbound ledger with operations cannot be automatically assigned to an account. A minimal nonce-to-transaction-hash reservation remains after terminal request cleanup, so a lower pending nonce after a deep reorganization fails closed. The ledger does not by itself establish chain finality or resolve unknown broadcasts. Records retained after an outage and permanent nonce reservations require storage and monitoring. No production HTTP, funding or operational guarantees are claimed.

## Dry deployment and live dependencies

`contracts/script/Deploy.s.sol` checks chain, known proxy and EIP-1967 implementation code hashes, deploys the hash implementation, verification suite and factory, and rechecks suite addresses. This command simulates the pilot with an explicitly synthetic trustee and never broadcasts.

```sh
cd contracts
forge script script/Deploy.s.sol:Deploy --sig 'run(address,address)' \
  0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd 0x0000000000000000000000000000000000abc124 \
  --rpc-url "$BSC_TESTNET_RPC" --sender 0x1D3e74FB0E098070270B5a975F80Cce0e5AEd9BE
```

[Simulation](evidence/deployments/forge-dry-run.json) produced 21 contract creations and zero receipts. No predicted address is a deployment. An actual pilot requires a funded, owner-recoverable testnet-only signer, a verified legacy contract and trustee, approved code hashes, independently checked signing configuration and a fresh Portal preflight. Never supply a key on the command line. Pin every linked runtime hash, transaction hash, verification key, chain ID, creation block and confirmed launcher record from actual receipts. On mismatch or reorg suspend new writes, rewind public projections and recheck receipts. Never reassign live funds to a replacement implementation.

## Recovery

After a live deployment has been authenticated, use a local manifest containing `chainId` 97, checksummed `launcher`, `factory`, decimal-string `policy` `portalImplementation` with the EIP-1967 implementation address, `implementation` with the factory round implementation address, a `libraries` array containing all 13 linked library addresses, and `runtime` keyed by checksummed contract address with Keccak runtime hashes for the Portal, its implementation, factory, launcher, round implementation, hasher, six verifiers and all 13 linked libraries. Independently check the pinned proxy implementations and linked libraries. A public manifest for the closed synthetic Testnet cancellation round is in `evidence/deployments/testnet-cancellation-manifest.json`; it is an example to authenticate independently, not a manifest for every round.

`node ops/recover.js MANIFEST NOTE METHOD DESTINATION OUTPUT` reads the passphrase from file descriptor 3 supplied by a confidential local source. Methods are `auto`, `unused`, `allocation`, `refund` or `departed`. `auto` selects a candidate from the complete public inventory and terminal outcome on the local device; it fails when no transaction is currently available or the state is inconsistent. It queries the entire public inventory at one block, checks the hash again, restores the note locally and writes a new mode-0600 unsigned transaction file. It does not broadcast, guarantee finality or check that a marker is unspent via a holder-specific lookup. A previously spent note can therefore produce a candidate proof that the contract will reject. Check current state, network, destination, fees, data and expiry before submitting. Direct submission can reveal sender linkage. Do not use the studio's synthetic note for this procedure. The standalone CLI was exercised against the closed synthetic Testnet cancellation round using its locally held encrypted note. It generated a proof and an unsigned transaction, and a read-only chain call rejected that already-spent note; no CLI transaction was broadcast. See `evidence/deployments/recovery-cli-live.json` and `scripts/test-live-cli-recovery.js`. The `auto` path was also checked against a cancelled and replaced same-host synthetic round, where the contract rejected already-spent refund entitlements: `evidence/deployments/recovery-cli-auto-replacement-live.json`. These tests use locally held synthetic notes and are not independent owner recovery demonstrations.

## Custody

`node scripts/role-vault.js check` validates local role custody without outputting keys. The temporary owner-only directory is `~/.local/state/convene-97`. Only `addresses.json` contains the role-address inventory. Do not publish the role mapping. Do not copy or expose the local identity. Once an authenticated owner age public recipient is supplied, `node scripts/role-vault.js handover PUBLIC_RECIPIENT` creates a new private `owner.age` encrypted to that recipient. Its version-1 JSON contains the synthetic wallet keys and decrypted notes found directly in the vault directory whose names match `[a-z0-9-]*note[a-z0-9-]*.age`; verify the inventory and separately include any recovery material stored elsewhere. The encrypted bundle is spend-capable and must remain restricted. Transfer ciphertext using restricted owner-controlled storage and confirm independent restore and address checks without exposing the identity, decrypted bundle or notes. The workflow does not overwrite an existing vault or export. A local round trip with a temporary recipient was verified in `evidence/deployments/owner-bundle-local-check.json`; it is not an owner handover. No owner export has been made. Temporary workspace storage can disappear. Never use these disposable keys for any other chain or real assets.

## Current Testnet pilot contracts

The factory at `0x64B191D795A252cCffDaDBEA29A2F48e131281AD` and its verifier suite were deployed on chain 97 in 21 confirmed transactions. Public receipts and runtime hashes are in `evidence/deployments/testnet-contracts.json`, and the onchain factory configuration is in `evidence/deployments/testnet-configuration.json`. Six proof verifiers were exercised with valid and mutated public inputs through read-only Testnet calls at block 149927566. Sourcify source matches are documented below; separate BscScan source verification remains outstanding. The synthetic WBNB asset and trustee are fixed in the factory. A closed synthetic cancellation launcher exists; there is no live launched token or pool yet. The deployment was performed from the locally held disposable deployer and remains subject to the owner handover described above.

The relay now includes `services/relay/src/http.js` and `services/relay/src/main.js`. The process accepts a configuration file and an isolated SQLite path, reads the dedicated chain-97 signer from file descriptor 3, validates the chain and launcher allowlist and binds only to loopback. It has not been deployed or exercised against live transactions. A production deployment still needs a correctly configured TLS ingress, restricted network access, independently protected signer, rate limits, privacy-safe logs and reconciliation monitoring. The HTTP boundary never requires note openings or witnesses, but public proof calldata and network timing remain visible to the relay.


## Public source verification

The chain-97 deployment source verification records, including contract addresses and Sourcify job IDs, are in `evidence/deployments/sourcify-verification.json`. Sourcify `match` and `exact_match` have different meanings; neither is an independent security review. The integrated token launch remains a separate unverified gate.

## Experimental client relay option

The recovery and replacement pages support a user-selected HTTPS relay origin; no relay is hosted or supplied by Convene. A separately operated relay must allow the exact frontend origin with its `allowedOrigin` setting, enforce TLS and ingress limits, protect its isolated chain-97 signer and ledger, and avoid request/IP logs. Never send a note, witness or passphrase to an operator. The client sends only the proof-bearing public transaction and a short-lived ephemeral authorization. The relay learns network metadata and public transaction details, and the wallet RPC can still link activity.

A transport failure is ambiguous: the relay may already have broadcast. The browser keeps the exact envelope only in memory for a bounded retry. Closing the page or selecting “Forget relay tracking” removes that local capability without cancelling the transaction. Chain checks should be made before taking another action. Relay status alone never establishes confirmation; the client checks the selected RPC's canonical receipt and the actual transaction fields. The RPC remains a trust dependency and the relay path has not been tested against a deployed public service. The simulated browser check is `scripts/test-relay-browser-live.cjs` and requires the local synthetic closed-round note; it intentionally cannot broadcast.

## Read-only synthetic launch budget

`CONVENE_TESTNET_RPC=RPC_URL node scripts/preflight-synthetic-success.js` checks chain 97, 25 pinned deployed runtimes, the Portal implementation, factory configuration, current native quote configuration, deployer balance and gas-price observation at a pinned block. It runs a read-only **launcher registration** simulation and produces an indicative budget for the prior five-native-seat, three-legacy-seat, prefunded-replacement synthetic policy. It assumes the documented USD 750 floor and a 1x multiplier for a disabled factory and rounds each fixed native unit upward. It does not simulate token creation, verify another operator's funds, include gas, prove Flap launch acceptance, or authorize deposits. The sampled block, calculations and limitations are in `evidence/deployments/synthetic-success-preflight.json`. Re-run immediately before further planning and independently verify current partner rules, salt, contracts, recovery and exact balances. A read-only registration simulation is not a launch receipt.

The relay also reserves hashes of public single-use markers while operations are pending, unknown or confirmed, rejecting a different envelope that targets the same public action. A depth-confirmed revert releases the marker so a fresh proof can be attempted; a later deep reorganization can still cause a race, although the contract's own single-use checks remain authoritative. Hash reservations and nonce-to-transaction-hash records grow over time and carry transaction-level correlation. Old ledgers without these operation reservations fail closed for new submissions and require a separately reviewed migration. This behavior has only local simulated-chain tests; the service has not been deployed.

## Synthetic interrupted-journey checks

The following checks use actual deployed Flap and Convene code copied into an isolated chain-97 Anvil fork. Their balances, notes, actors, time changes and receipts are synthetic; they never broadcast to public Testnet. The fork-only recovery runner is not an authorized live settlement coordinator and must not be used as one. Start the read-only proxy in one terminal, then run a selected check in another:

```sh
python3 scripts/archive-rpc-proxy.py
ANVIL_BIN=/path/to/pinned/anvil python3 scripts/run-fork-check.py test-intent-dispatch-fork.js
ANVIL_BIN=/path/to/pinned/anvil python3 scripts/run-fork-check.py test-recovery-runner-fork.js
CONVENE_FORK_EXTERNAL_PAID=1 ANVIL_BIN=/path/to/pinned/anvil python3 scripts/run-fork-check.py test-recovery-runner-fork.js
ANVIL_BIN=/path/to/pinned/anvil python3 scripts/run-fork-check.py test-launch-recovery-fork.js
ANVIL_BIN=/path/to/pinned/anvil python3 scripts/run-fork-check.py test-journaled-launch-fork.js
```

The proxy only forwards listed read methods and rejects individual or batched broadcast requests. It binds to `127.0.0.1:18554` and uses PublicNode, which served historical state during the recorded run but may be unavailable or prune data. The wrapper checks the upstream chain ID, starts a fresh fork with periodic synthetic blocks, and terminates it when the check ends. The tests create and erase restricted local synthetic key and note files. Inspect and preserve the run directory and journal rather than retrying blindly if a **real** recovery is interrupted; these ephemeral test procedures do not replace an owner-controlled backup or live incident plan. The journal's labels and encrypted intents can link operations and must not be published. All fixture actors are on one host; the trustee is impersonated in the fork launch. The authorization map is generated by the same test process. None of this is evidence of independent participants, production readiness, or a genuine Testnet token launch.

For the recorded read-only two-provider round comparison, start a second proxy with `CONVENE_ARCHIVE_PROVIDER=bnb CONVENE_ARCHIVE_PORT=18556 python3 scripts/archive-rpc-proxy.py`, then run `node scripts/test-matched-round-live.js`. It reads only public round state. The two endpoints agreed at one confirmed block in `evidence/deployments/matched-round-two-rpc.json`; this does not establish independent operation, state-proof verification or immunity from common omissions. `node scripts/test-payment-history-live.js` separately compares the complete public payment events from both endpoints without note-specific filters.

`node scripts/test-testnet-rpc-guard-readonly.js` checks the experimental loopback write guard's chain and genesis without creating a signed transaction or broadcasting. The guard is not yet wired to a complete live coordinator. It limits signed transactions by chain, journal state, sender, destination, selector, per-transaction value and gas, and a configured minimum remaining balance. It does not verify the full meaning of every calldata field or impose a cumulative spend budget. Use a dedicated signer and prevent concurrent transactions from other processes; a latest-balance read may not reflect external pending transactions. Proof-bound authorization, exact budget reconciliation, owner-controlled backup and independent review are still necessary.

The local indexer's database now binds the watched addresses to the checkpoint. If the set changes, create a new isolated database and reindex the complete desired set from a trusted anchor; do not attach new addresses to an existing checkpoint or delete an existing database containing needed evidence. Old populated databases without a stored watch set cannot be automatically authenticated and fail closed. Public RPC responses can still omit events or present dishonest chain data, and the current whole-snapshot storage layout has not been qualified for production scale. `evidence/deployments/indexer-refund-readonly.json` records a read-only check against the historical synthetic refund event; no hosted indexer is deployed.

For additional consistency checking, `pollChain` accepts `{secondProvider}` and requires both chain-97 RPC endpoints to agree on the ancestor, each block and all returned public logs before applying a batch. A second endpoint increases requests and can reduce availability. It does not prove the providers are independently operated or that both did not omit the same event. `node scripts/test-indexer-two-rpc.js` checked one previously published synthetic refund event using PublicNode and a BNB Testnet endpoint; no transaction was sent. `evidence/deployments/indexer-two-rpc-readonly.json` records the run. Other tested endpoints returned an RPC limit error, a free-plan timeout or an HTTP error; do not upgrade a paid plan to reproduce this check.

`CONVENE_TESTNET_RPC=CHAIN97_RPC ANVIL_BIN=ANVIL_PATH node scripts/test-issuer-browser-fork.cjs` exercises synthetic issuer root publication in an isolated local fork after checking the source chain ID. It creates synthetic fork balances and cannot establish a public receipt. See `evidence/deployments/issuer-browser-fork.json`. The current observed test-funding preflight is `evidence/deployments/synthetic-success-preflight-150919749.json`; prior observations remain for comparison.

The selective-disclosure request flow stores issued request scopes and used flags in the verifier's browser IndexedDB. It does not require a service. `node scripts/test-disclosure-store.cjs` exercises mismatch rejection, concurrent consumption in two tabs and replay after refresh. `node scripts/test-disclosure-browser.cjs` checks mobile request creation and import. `node scripts/test-disclosure-request-live.cjs` uses an already closed same-host synthetic round and the local encrypted synthetic note files to exercise the read-only proof workflow; it makes no transaction. Browser storage is neither a globally shared replay registry nor durable against clearing the profile. Never use a real participant's note or secrets as a fixture.

`ops/lib/transaction-budget.js` provides an optional conservative budget check for a single locked run. It reads both required restricted journals and their encrypted signed transactions, charges each transaction's full value plus gas limit times gas price, and rejects duplicates, conflicting nonces, unlisted senders and exceeded per-sender or total caps. Configure `checkBudget` on `JournaledJourney` or `DurableDispatch` only while holding one lock across both journal writers, initialize both journals, retain all encrypted signed files and use dedicated signers. This overcounts reverted transactions and never subtracts refunds. It cannot detect outside transactions, missing or tampered journal history, cross-process lock bypass, dishonest RPC balances or assets held outside the journal. It is not yet connected to a complete live coordinator and has not been used for a public broadcast. `scripts/test-intent-dispatch-fork.js` exercises a synthetic over-budget rejection and an exact retry on a local fork (`evidence/deployments/budget-dispatch-fork.json`).

The policy-specific full synthetic fork journey now supplies an encrypted budget policy to both launch and recovery processes and initializes both journals under the shared lock. Its [combined test](evidence/deployments/journaled-launch-recovery-fork.json) includes interrupted launch and payout acknowledgements. The fork test impersonates its trustee outside this budget; older standalone recovery fixtures may omit a budget entirely. This mechanism is not mandatory in, or connected to, any complete public-Testnet coordinator.

To reproduce the read-only common-block preflight, run the PublicNode and BNB Testnet read-only proxies on loopback ports 18554 and 18556 as described above, then run `CONVENE_PREFLIGHT_RPC_A=http://127.0.0.1:18554 CONVENE_PREFLIGHT_RPC_B=http://127.0.0.1:18556 node scripts/compare-preflight-testnet.js`. It compares the public observations at one confirmed block and rechecks the anchor. Gas prices are separate latest observations, not fixed-block values. Two matching endpoints are not a proof of independent operation, honest state, finality, launch permissions or future execution.

The experimental loopback Testnet guard checks chain ID and genesis from both BNB Testnet data-seed and PublicNode, requires matching latest balances, and rejects nonce disagreements or unknown pending transactions before forwarding. An exact pending retry is allowed only when both endpoints return that same hash, sender and nonce. The read-only checks are `node scripts/test-testnet-rpc-guard-readonly.js` and, with the two read-only proxies running as above, `node scripts/test-nonce-two-rpc.js`. These observations are not atomic with broadcasting and RPC mempools may omit transactions. The guard does not currently integrate the journal budget or independently authorize calldata, so it is not sufficient for live launch operation.

The loopback guard accepts only JSON requests addressed to `127.0.0.1` and rejects requests carrying browser origin or fetch-site headers. This reduces exposure to cross-origin web requests and host-header rebinding; it does not authenticate local processes or stop them from directly accessing the Testnet. Keep the listener private and do not treat this boundary as authorization to spend.

`ops/lib/journal-history.js` provides an optional two-source consistency check over the entries supplied from both journals. Use it under the same run lock, with authenticated complete journals, before signing and before rebroadcast. It queries public confirmed transaction hashes and blocks from both RPC providers, which exposes request timing and correlation to them. It cannot detect missing journal entries or outside transactions and cannot prove provider independence. The read-only reproduction `node scripts/test-journal-history-live.js` uses the two loopback proxies and the already-public synthetic cancellation receipts. The local fork check is `ANVIL_BIN=/path/to/anvil python3 scripts/run-fork-check.py test-intent-dispatch-fork.js`.
