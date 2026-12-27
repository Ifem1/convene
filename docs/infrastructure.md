# Isolated infrastructure inventory

As of 2026-12-20, a dedicated Vercel project named `convene-research-preview` (project ID `prj_zddjvJIWhpzvt374sSS4c7JNw7pU`) exists under the connected team. Deployment `dpl_9DpG6WKCtsavbo7pHstJEgeJKb5k` is reported READY and its HTML was fetched successfully through the Vercel connector. URL: https://convene-research-preview.vercel.app/ . This static research preview does not implement protocol transactions; it has no database, wallet, server-side secrets, relayer, indexer, deployed contracts, Git-linked CI/CD, or user accounts. Vercel reported project-level SSO protection with its existing default settings; access can depend on deployment URL and account settings. No protection setting was changed. Deployment was sent from locally built files, not a Git commit.

Cloudflare's connected account was queried read-only. No matching Convene Worker or D1 database was found. No Cloudflare resources or other projects were changed. A dedicated indexer and relayer must be implemented before choosing or provisioning their resources, and free-tier limits and retention must be checked against their actual design. Do not add unnecessary paid services.

The app bundles fonts under their included SIL Open Font Licenses and the observed browser test made no external requests. This is a limited local test, not a comprehensive privacy audit. The Vercel hosting layer can receive standard HTTP/network metadata. The site has no analytics configured in the observed project.

No testnet role keys have been generated or funded and there is no secure owner handover package. Before generating keys intended for custody, establish a restricted, durable handover path and confirm backup and access control; do not put keys in source, logs, recordings, or public deployment artifacts. The isolated workspace is not by itself evidence of durable owner-controlled custody.

## Updated studio deployment

On December 21 the same isolated project received the proof studio. The latest observed deployment is `dpl_4powqK8V8Q8jVF4fjhAHbsJjkPoY`, built locally from commit `5c95857b2fa6917316b567e3f33ea4658a8dc13f` after the dependency update. Production alias https://convene-research-preview.vercel.app/studio.html returned the studio. The plugin reported READY. All 25 public static files matched the local build using scripts/verify-site.py. The manifest is evidence/deployments/studio-files.json. No paid plan, Cron job, unrelated service, server-side wallet or database was changed. The plugin exposed project identity and deployment state but did not establish exact remaining plan quotas. Only static files were deployed. No production proof service, gas relay, persistent indexer or protected operation was deployed.

Cloudflare's [public limits](https://developers.cloudflare.com/workers/platform/limits/) indicate the Workers Free CPU budget is 10 ms per request. Browser WASM proving is kept local. There is no verified requirement for deploying a second static site or an empty D1 project. The local relay module uses a dedicated SQLite ledger and requires separately managed chain-97 gas, transport, authenticated launcher pins and operator review before use.

The [official faucet](https://www.bnbchain.org/en/testnet-faucet) displayed a requirement for 0.002 BNB on mainnet at the receiving address. Fresh test-only wallets do not meet that condition. No mainnet funds were used. The [BNB documentation](https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/) describes 0.3 tBNB per day through official community support. No messages were sent. The linked QuickNode faucet requested a wallet connection and reported low balance, and the linked Chainstack path returned Page Not Found. No claim or anonymous funding workaround was attempted. The isolated deployer had zero tBNB when checked. Sponsorship or authorized Testnet funds and independently recoverable credentials remain external dependencies.

A separate synthetic cancellation test now has real Testnet receipts in `evidence/deployments/testnet-cancellation.json`. Its public pinned manifest and independent state check are in `evidence/deployments/testnet-cancellation-manifest.json` and `testnet-cancellation-verified.json`. It uses no real participant data and is closed. The issuer and depositor keys were separately generated but administered on the same host. The refund paid the original synthetic wallet and does not demonstrate observational unlinkability.


Latest isolated synthetic preview: Vercel deployment `dpl_GFURpemYgeWXRKxpZjypifAw4oNX`, READY, at https://convene-research-preview.vercel.app/ . All 49 public static files matched the local build in `evidence/deployments/studio-files.json`. This does not deploy an indexer or relay or make the app audited.

Latest isolated preview: deployment `dpl_3zJxwHtBusmmoL2WrVgcyemokXPr`, READY, including the conservative recovery class warning. All 49 static files matched the locally tested build in `evidence/deployments/studio-files.json`. No relay, indexer or external monitoring was deployed.

Current preview deployment is `dpl_FtDMU8CXkJKvdtP5WjVVhkjkHusy`, READY, with 49 local-build file hashes verified.

## Relay hosting research

The connected Cloudflare account is accessible, but the existing relay is a long-running single-process Node service using `node:sqlite` and a local durable ledger. Cloudflare's [Node compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#enable-nodesqlite-module) describe `node:sqlite` as a stub in Workers; copying the process directly to a Worker would not provide its SQLite behavior. [SQLite-backed Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/) are a possible separately implemented coordination and persistence design, and [Cloudflare's pricing documentation](https://developers.cloudflare.com/durable-objects/platform/pricing/) lists a Free tier with hard limits. Account-specific remaining quota, safe single-signer nonce coordination, signer custody, backup/recovery, runtime cost, ingress and privacy behavior have not been validated for such a port. No Cloudflare Worker, Durable Object, database, scheduled trigger or paid resource was created.

[Workers Logs documentation](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) says invocation logs can include request URLs, headers and client IP metadata, and redaction is heuristic; request bodies are not included by default. The relay's status capability now travels in a POST body rather than a URL path, but an operator or proxy could still log bodies or correlate requests. Any future hosted design needs explicit privacy-safe logging configuration and verification; turning off invocation logs does not remove all infrastructure metadata or establish anonymity.

Latest preview deployment: `dpl_GSH933zAsbdvo7kr16nPraoABd23`, READY; all 49 static files matched the local build. The user-selected relay controls do not imply a hosted Convene relay.

Current static preview: deployment `dpl_3X7AxTvfPLSiYa3Cu75c2GfT7ghR`, READY, with all 49 published asset hashes checked. It does not host the relay.

Current static preview: deployment `dpl_BnqPUSdzhBuiTddWK76xiqvW58F1`, READY, with all 49 published asset hashes checked. The issuer workflow has only been exercised through a local fork; no hosted relay was added.

Current static preview: deployment `dpl_9vkk9PX2G5aXFqbnahiP1FpySQNH`, READY, from locally built commit `541bfcb`. All 49 hosted assets matched the local build. The automatic recovery selector does not establish that an entitlement is unspent; the relay and indexer remain unhosted.

Current static preview: deployment `dpl_5xXdja8x7B4nNTGC1h7JEkwM6RqU`, READY, from locally built commit `de9ba34`. All 49 hosted files matched. The deadline is now read within the verified snapshot; this does not guarantee RPC honesty, chain finality or successful live settlement.

Current static preview: deployment `dpl_E7GUAhyJWvhkaRD7wAVNKEHvkUq5`, READY, from locally built commit `54ae665`. All 49 hosted files matched. Automatic recovery checks both funding buckets and entitlement inventory locally; spend status remains unknown until checked by the contract.
