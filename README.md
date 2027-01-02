# Convene

A funding target alone cannot tell a founding community whether the builders, liquidity providers and contributors it depends on are committed. Convene is an experimental privacy-first pilot for conditional participation in Flap Pool Launch. Each active seat proves its decision in every applicable pass; a missing proof can lead to cancellation and recovery. The pilot supports up to eight seats.

![Convene’s fictional equal-funding comparison](evidence/readiness-home-desktop.png)

**[Open the research preview](https://convene-research-preview.vercel.app/)** · [Judge guide](docs/JUDGE_GUIDE.md) · [Verification matrix](REPORT.md) · [Protocol design](ARCHITECTURE.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Reproduction](DEPLOYMENT.md)

**Current boundary** — The site uses synthetic examples. Solidity and real Flap Portal code have executed on a local fork of BSC Testnet with simulated actors, balances and time. The factory, hasher and verifiers are deployed on BSC Testnet with recorded receipts. Two synthetic live Testnet rounds were registered, funded, cancelled and refunded; one exercised enrolled participation and consented replacement. No integrated token launch, independent audit or approved listing exists. All synthetic participants were controlled from one host, so these tests do not demonstrate independence or anonymity. Do not deposit assets.

## Try it

On the home page, compare two fictional groups with equal funding and reveal the missing-role cascade. The example is a plaintext educational model, not a proof or launch. Use **Verify proofs** in the studio to check the successful run, missing-role cascade, withheld-proof abort and eight-pass cascade. **Private note** generates a fresh decision proof on this device. Export an encrypted synthetic note and restore it in another browser. The recorded round cannot be joined. The studio uses local WASM and has no operator telemetry integration. An experimental direct recovery screen can use a wallet with an independently obtained deployment manifest and encrypted note. Both recorded live rounds are closed after their synthetic refunds. The experimental transaction screens are unaudited and have not completed an end-to-end browser journey on Testnet.

The experimental disclosure tool lets a recipient create a scoped request and a participant import it before generating a non-spending proof. The recipient’s browser records whether its request was used. This check does not carry across devices or survive clearing browser data; the proof does not establish identity or an unspent entitlement.

The latest implementation is on the [`work` branch](https://github.com/Ifem1/convene/tree/work); the repository default branch may differ. The [competition and comparison notes](docs/COMPETITIVE_ANALYSIS.md) separate public claims from verified evidence. No root project license has been selected; dependency licenses are documented separately and no license choice is implied.

## Reproduce locally

Use Node 24.22.3. The initial build fetches two public setup files over HTTPS and checks SHA-256. For offline builds with an existing pinned CRS directory set `CONVENE_CRS_DIR`. A Chromium executable and Playwright's ffmpeg are needed for recordings.

```sh
npm ci --ignore-scripts
npm test
npm run build
node scripts/test-local-prover.js
node scripts/test-studio.cjs
node scripts/test-comparison-browser.cjs
node scripts/compare-readiness.js
forge test --root contracts --match-contract VerifierTest -vv
forge test --root contracts --fork-url https://data-seed-prebsc-1-s1.bnbchain.org:8545 --match-contract '.*ForkTest' -vv
```

The [deployment guide](DEPLOYMENT.md) includes versions, reproduction commands and restrictions. [Raw evidence](evidence/) includes the clean checkout log, proof timings, the continuous studio recording, fork checks and site hashes. See [measured costs](docs/benchmarks.md). The original six reference tests and December 20 specification are preserved. [PRD.md](PRD.md) is the canonical December 21 specification.

## Repository map

- `contracts/src` contains the factory, per-round implementation, partner library, official Flap interfaces and generated EVM verifiers. Tests and synthetic fixture proofs are under `contracts/test` and `contracts/fixtures`.
- `circuits/protocol` holds the Noir statements, public field order and browser bytecode. The original comparison experiment is isolated in `circuits/experiments`.
- `packages/sdk` implements independent note secrets, commitments, encrypted transfer and recovery, public-state reconstruction, witness construction and local proving. `packages/policy` is a synthetic plaintext oracle only.
- `apps/web` and `apps/client` supply the site and worker. `services/indexer` and `services/relay` are local components. `ops/recover.js` prepares unsigned exit calldata against independently pinned live state when available.
- `CHECKPOINT.md` records the current continuation point. `REPORT.md` lists every FR and A gate with its limitations.
