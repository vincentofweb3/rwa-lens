# RWA Lens

Dispersion, concentration, freshness and volatility for tokenized real-world assets, with
evidence receipts. A TypeScript library, a CLI and an MCP stdio server over the CoinMarketCap
real-world-assets API. Hackathon track: Real World Assets.

Live site: `https://rwa-lens-ashen.vercel.app/`. Repository:
`https://github.com/vincentofweb3/rwa-lens` (public). Submission package:
`docs/SUBMISSION.md`. How this compares to the other public entries in this track:
`docs/LANDSCAPE.md`.

## Why this exists

Real-world assets are off-chain assets that are tokenized and brought on-chain
`[VERIFIED: https://coinmarketcap.com/academy/glossary/real-world-assets-rwas]`. Most RWA
dashboards show a price, but a price alone does not say whether it can be trusted. The same
tokenized asset can trade at 100.00 on one venue, 99.80 on another and 100.90 on a third, with
80% of the volume on one venue and a quote that has not updated in a day. CoinMarketCap Academy
names exactly these risks: token values that disconnect from their backing, and assets that are
"less liquid and harder to liquidate than on-chain assets"
`[VERIFIED: https://coinmarketcap.com/academy/article/real-world-assets-rwa-bridging-the-gap-between-defi-and-tradfi]`.
RWA Lens turns them into five auditable metrics. Every number carries a receipt naming the
endpoint, the request, the formula and the inputs it was computed from.

## Metrics

| Metric | Meaning | Formula |
|--------|---------|---------|
| `price_dispersion` | The same asset priced differently across venues, or across issuers' tokens | population stdev of comparable prices / mean; prices more than 2x from the highest-volume quote are excluded |
| `volume_concentration` | Dependence on a single venue or issuer | sum of squared volume shares (HHI) |
| `quote_freshness` | Age of the newest quote | now - newest `last_updated` |
| `historical_volatility` | Movement over the observed window | stdev of log returns of daily `average_tokenized_price`, annualized by `sqrt(365)` |
| `composite_risk` | One comparable triage number | 100 x weighted mean of clamped components |

Weights: dispersion 0.30, concentration 0.20, freshness 0.15, volatility 0.25, liquidity 0.10.
The liquidity component is `1 - min(1, total 24h volume / 1,000,000)`, so thin volume raises
risk. `npm run rwa -- explain` prints the same list from the code.

## What the CoinMarketCap API enabled, and what it made awkward

- **Enabled:** one `quotes/latest` call returns every tokenized version of an asset with its
  issuer, price and 24h volume, so the price gap between issuers (PAXG vs XAUt for gold) needs
  no per-chain or per-exchange integration.
- **Awkward:** `market-pairs/list` answered HTTP 403 (error 1006, plan does not support this
  endpoint) on our key, although the reference lists it on every plan, so the lens had to fall
  back to the per-issuer tokens in `quotes/latest`.

Details and sources: `docs/SUBMISSION.md` and `docs/FACTS.md`.

## Install and run

```bash
npm install
npm run build
npm test
npm run lint
npm run typecheck
```

Demo, no key needed. It replays `fixtures/live` if a recording exists, otherwise the synthetic
`fixtures`, and says which on screen:

```bash
npm run rwa -- demo
npm run rwa -- demo --pace 1500
```

Offline commands against any fixture directory:

```bash
npm run rwa -- list --fixture fixtures
npm run rwa -- lens --asset 1 --fixture fixtures --now 2026-11-25T12:00:00.000Z
npm run rwa -- compare --assets 1,2,3 --fixture fixtures
npm run rwa -- receipts --asset 3 --fixture fixtures --now 2026-11-25T12:00:00.000Z
```

Live, with a CoinMarketCap Pro API key. The CLI and the MCP server load `./.env` if it exists,
using Node's built-in `process.loadEnvFile`. An exported variable works too.

```bash
echo 'CMC_PRO_API_KEY=...' > .env
npm run rwa -- list
npm run rwa -- lens --asset <rwa_id>
```

Record one raw payload per endpoint, as evidence and as a regression fixture:

```bash
npm run rwa -- record --out fixtures/live
npm run rwa -- record --out fixtures/live --asset <rwa_id> --issuer <issuer_id>
```

`record` refuses to start without `CMC_PRO_API_KEY`. It sends the key only as a header and
checks every response and the manifest for the key before writing. It writes the raw response
bodies plus `manifest.json` with the endpoint name, request URL, timestamp, HTTP status,
`error_code` and `credit_count` of each request. Failed and skipped requests stay in the
manifest, and the command exits non-zero.

Experimental, opt-in: per-token integrity against `/v5/cryptocurrency/ohlcv/historical`. Not part
of `composite_risk`, not called by `demo`/`lens`/`compare`, because it costs one credit per priced
token live. No live capture of this endpoint exists yet; see `docs/SUBMISSION.md` and
`docs/FACTS.md`.

```bash
npm run rwa -- integrity --asset <rwa_id> [--fixture <dir>] [--days 30] [--json]
```

MCP server over stdio:

```bash
npm run mcp              # live mode
npm run mcp -- --fixture fixtures
```

Tools exposed: `rwa_list_assets`, `rwa_lens`, `rwa_compare`, `rwa_metric_explain`.

## Configuration

| Variable | Default | Purpose |
|----------|---------|---------|
| `CMC_PRO_API_KEY` | unset | Pro API key, required for live calls and `record` |
| `CMC_BASE_URL` | `https://pro-api.coinmarketcap.com` | API host |
| `CMC_TIMEOUT_MS` | `15000` | per-request timeout |
| `CMC_CACHE_TTL_MS` | `45000` | response cache window |

The key is read from the environment at call time. It is never written to disk and never logged.

## Endpoints used

All requests go to `https://pro-api.coinmarketcap.com` with the `X-CMC_PRO_API_KEY` header
`[VERIFIED: https://coinmarketcap.com/api/documentation/guides/authentication]`.

| Endpoint | Path | Used for |
|----------|------|----------|
| RWA quotes latest | `/v5/real-world-assets/quotes/latest?rwa_id=` | asset identity; `tokens[]` per issuer when market pairs are unavailable |
| RWA market pairs | `/v5/real-world-assets/market-pairs/list?rwa_id=` | dispersion, concentration, freshness when the plan allows it |
| RWA quotes historical | `/v5/real-world-assets/quotes/historical?rwa_id=` | volatility |
| RWA list | `/v5/real-world-assets/assets/list` | `list`, MCP `rwa_list_assets`, `record` |
| RWA ID map, RWA info, issuers list, single issuer | `/v5/real-world-assets/map`, `/info`, `/issuers/list`, `/issuers` | `record` evidence capture |
| Cryptocurrency OHLCV historical | `/v5/cryptocurrency/ohlcv/historical?id=&interval=1d` | `integrity` (experimental, opt-in) |

Paths, parameters and field names:
`[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets]`.
Field names come from the documented example responses. The first live recording
(2026-11-26) matched them on every endpoint that answered
`[VERIFIED: local file fixtures/live/manifest.json]`. `src/normalize.ts` reads the documented
shape first and keeps the older spellings as fallbacks. Rows it cannot interpret are skipped,
not thrown. Per-field citations are in `docs/FACTS.md`.

### When market pairs are not available

On the recording key, `market-pairs/list` answered HTTP 403 with `error_code` 1006, "Your API
Key subscription plan doesn't support this endpoint."
`[VERIFIED: local file fixtures/live/market-pairs.json]`. The lens then measures the asset
across its tokenized versions from `quotes/latest` `tokens[]` (for gold: PAXG, XAUt, XAUM and
others). Dispersion becomes the price gap between issuers' tokens, concentration the
dependence on one issuer's token, and freshness the asset's `last_updated`. The lens output
prints the basis and the failure, and the affected receipts cite `quotes/latest`. Tokens of one
asset can be priced in different units (per ounce and per gram for gold), so prices more than
2x away from the highest-volume quote are excluded from dispersion, named in the receipt, and
flagged `mixed-denominations`. Tokens listed without a price (each stock's Dinari token in the
live recording) are kept and reported as "without a price" instead of being dropped.

## Fixtures

`fixtures/` holds synthetic payloads in the documented response shape, with a `manifest.json`
of `kind: "synthetic"` and `synthetic:` request URLs. Every name, id and number in them is
invented. `fixtures/live/` is where `record` writes a real capture with `kind:
"live-recording"`. Both directories use the same layout, so `--fixture` and `demo` read either.
Receipts from fixtures always cite `fixture://<dir>/<file>`, never a live endpoint.

## Public site

Live: `https://rwa-lens-ashen.vercel.app/`.

`site/` is a static page (plain HTML/CSS/JS, no framework, no build step) plus one Vercel Node
serverless function, `api/lens.ts`. The page tries the live function first and falls back
to a pre-recorded snapshot (`site/data.json`, generated from `fixtures/live`) when the function
is unreachable or the deployment has no key; the function itself does the same thing
server-side, so the page works whether or not it has ever been deployed.

```bash
cd site && npx serve .              # view the static page locally, no key needed
vercel link && vercel env add CMC_PRO_API_KEY && vercel --prod   # deploy; see docs/SUBMISSION.md
```

## Layout

```
src/types.ts        domain types
src/config.ts       environment configuration and optional .env loading
src/cache.ts        TTL and async-TTL caches
src/normalize.ts    payload normalisation for the documented shapes, with fallbacks
src/cmc-client.ts   authenticated client with caching, timeouts and error mapping
src/data-source.ts  live and fixture data sources
src/recording.ts    the recording manifest format
src/recorder.ts     `record`: one raw payload per endpoint plus a manifest
src/demo.ts         `demo`: the scripted, key-free walkthrough
src/analyzer.ts     the metrics and the composite score
src/receipts.ts     evidence receipts, formulas and the receipt hash
src/token-integrity.ts  experimental per-token integrity computation (peer-median deviation)
src/ohlcv-source.ts  live and fixture sources for /v5/cryptocurrency/ohlcv/historical
src/service.ts      the shared service used by the CLI and the MCP server
src/cli.ts          command line interface
src/mcp/stdio.ts    minimal JSON-RPC 2.0 stdio transport
src/mcp/server.ts   tool definitions and handlers
tests/              unit tests, no network
fixtures/           synthetic payloads and manifest
docs/               facts with citations, submission package, competitive landscape
site/               static page plus the Vercel proxy function
```

The runtime dependency set is empty. The MCP server is implemented directly on JSON-RPC 2.0 over
stdio rather than through an SDK, and `.env` loading uses Node's built-in loader.

## Facts

Every external claim in this repository is tagged in `docs/FACTS.md`.
