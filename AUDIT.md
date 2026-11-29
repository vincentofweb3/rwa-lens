# Audit — RWA Lens

## What was built

A TypeScript package that computes five metrics over the CoinMarketCap real-world-assets
endpoints, attaches an evidence receipt to each metric, and exposes the result through a
library, a CLI and an MCP stdio server. It also has a `record` command that captures one raw
payload per endpoint with a manifest, and a key-free `demo` that replays a recording or the
synthetic fixtures.

## Pass of 2026-11-26: reconciliation with the published API

- Read the RWA section of the Pro API reference, the schema page and the authentication guide
  on `coinmarketcap.com`. `docs.coinmarketcap.com` did not resolve from this environment.
  Sources and per-field citations are in `docs/FACTS.md`.
- The published shape differs from the first guess:
  - `market-pairs/list`, `quotes/latest` and `quotes/historical` need an `rwa_id`.
    `market-pairs/list` takes exactly one asset.
  - Each market pair carries its own `quotes[]` and `exchange_reported_quotes`.
  - History is asset-level (`average_tokenized_price`), not per pair.
  - Asset rows sit under `data.rwa_assets[]` keyed by `rwa_id`.
  - Issuer ids are 24-character hex strings.
  - `status.error_code` may be a string.

  The client, data sources, normalizer, fixtures and tests were changed to match. The older
  spellings stay as fallbacks.
- Fixed a client bug: a string `error_code` such as `"4001"` was treated as success.
- Fixed an analyzer bug: the liquidity component was `min(1, volume / 1,000,000)`, so more
  volume meant more risk. It is now `1 - min(1, volume / 1,000,000)`. Rankings changed as a
  result: on the synthetic fixtures the single-venue, stale, thin asset now ranks first (53.26)
  and the deep three-venue asset last (14.05).
- The `quote_freshness` receipt now records the evaluation time and threshold actually used, and
  the `composite_risk` receipt records the weights and total volume, so both can be recomputed
  from the receipt.
- `limit` is clamped to the documented maximum of 250. The live source asked for 500 before.

## Pass of 2026-11-26, after the first live recording

- The human ran `record` with a real key at 2026-11-26T17:33:42Z. Seven of eight endpoints
  answered HTTP 200. Market pairs answered HTTP 403, `error_code` `"1006"`, "Your API Key
  subscription plan doesn't support this endpoint." `[VERIFIED: local file fixtures/live/manifest.json]`.
- All seven successful payloads normalized with the documented field names; no fallback was
  needed. `status.error_code` is the string `"0"` on success.
- Added a token basis: when market pairs fail or are empty, the lens measures the asset across
  `quotes/latest` `tokens[]`. The lens, the demo and the receipts state the basis and the
  failure reason. A network error still fails loudly.
- Live data showed tokens of one asset in different units (gold per ounce near 3,560 USD and
  per gram near 114 USD). Dispersion now uses the highest-volume quote as the reference and
  excludes prices more than 2x away, names them in the receipt and flags `mixed-denominations`.
- `record` now captures info, quotes latest and history for the top five assets with tokens,
  so the demo can rank several assets. Market pairs stay single-asset as the API requires.
- The synthetic fixtures gained a fourth asset whose market-pairs entry imitates the 403, so the
  token basis is covered offline. It is labelled synthetic like the rest.

## Pass of 2026-11-26, after the five-asset recording

- The five-asset recording (10 credits) confirmed comma-separated `rwa_id` requests and the
  documented history credit rule. Market pairs still answered 403.
- Each stock's Dinari token arrives with `price`, `market_cap` and `volume_24h` all `null`. The
  normalizer used to drop such tokens silently. They are now kept as pairs without a quote, and
  the lens, demo and dispersion receipt list them as "without a price". Scores are unchanged;
  receipt hashes changed because the receipt gained the `unpriced` list.

## Validation observed in this environment

| Command | Result |
|---------|--------|
| `npm run build` | passes, no diagnostics |
| `npm test` | 8 files, 120 tests, all passing |
| `npm run lint` | passes, no findings |
| `npm run typecheck` | passes for `src` and for `src` + `tests` |
| `npm run rwa -- demo --fixture fixtures` | prints the 5 sections; source line says SYNTHETIC; ranking SRET 53.26, SGLD 30.45, SSLV 21.91 (token basis), STBL 14.05 |
| `npm run rwa -- demo` (replays the five-asset `fixtures/live` of 2026-11-26T17:51:18Z) | source line says LIVE RECORDING; ranking NVDA 20.86, GOLD 17.06, GOOGL 16.02, MSFT 15.17, AAPL 11.83 on the token basis with the 403 reason; Gold excludes CGO and VNXAU as a different unit; each stock reports its Dinari token as without a price |
| `npm run rwa -- receipts --asset 2 --fixture fixtures/live --now 2026-11-26T17:51:18.149Z` | prints the same receipt hash as the demo shows for NVDA |
| `npm run rwa -- receipts --asset 3 --fixture fixtures --now 2026-11-25T12:00:00.000Z` | receipt hash matches the hash the demo prints for the same asset |
| `npm run rwa -- record --out <scratch dir>` with `CMC_PRO_API_KEY` unset and no `.env` | exits 1 with the missing-key message; the output directory was not created |
| `./scripts/validate.sh` (repository root) | not run in this pass: it can install dependencies in the other four project folders, which this pass was not allowed to touch |

Node v22.23.4, npm 10.9.9 `[VERIFIED: local environment]`.

## What is NOT verified

- The live calls were made by the human on their machine, not from this environment, which has
  no network access and no key. The evidence is `fixtures/live/`.
- `market-pairs/list` has never answered 200 for us, so its live payload shape is unconfirmed.
- NVDA's tokenized history has a -11.5% day and a +19.7% day three days apart; whether that
  tracks the stock is unverified.
- The fixtures are synthetic and labelled so: `kind: "synthetic"` in the manifest, `synthetic:`
  request URLs, `fixture://` endpoints in every receipt, and a SYNTHETIC line in the demo.
- The MCP server implements the core JSON-RPC methods (`initialize`, `ping`, `tools/list`,
  `tools/call`) by hand. It has not been tested against a real MCP client such as an IDE.

## Risks

- Composite risk weights are a judgement call, not a measured calibration. They are explicit in
  `src/analyzer.ts` and printed by `npm run rwa -- explain` and in each composite receipt.
- Freshness defaults to a 300 second stale threshold and is not tuned per asset class. Tokenized
  stocks and funds may legitimately go quiet outside market hours.
- Freshness uses the newest pair quote, so one live venue hides a stale one. Concentration and
  dispersion still show the stale venue's weight and price.
- `compare` costs three requests per asset on the live path.

## Next steps for a human

1. Record the screen using the script in `docs/SUBMISSION.md`.
2. Make the repository public and put its URL in the X post, then post it.
3. Check in the CoinMarketCap dashboard whether the Startup-tier upgrade has applied, then
   re-record to see whether market pairs answer.
