# Facts

Every external claim in this project, with its tag.

The API reference was read on 2026-11-26 from the CoinMarketCap Pro API reference pages listed
below. `https://docs.coinmarketcap.com/` did not resolve from this environment that day (DNS
lookup failed), so earlier citations to it are replaced by the `coinmarketcap.com` pages that
were read. "Documented" below means the field appears in the published reference. The section
"Observed live" lists what the first real recording (2026-11-26T17:33:42Z) confirmed.

Short names used in this file:

- `REF` = `https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets`
- `SCHEMAS` = `https://coinmarketcap.com/api/documentation/pro-api-reference/~schemas`
- `AUTH` = `https://coinmarketcap.com/api/documentation/guides/authentication`

## Verified: transport and envelope

- Base URL `https://pro-api.coinmarketcap.com`
  `[VERIFIED: https://coinmarketcap.com/api/documentation/guides/authentication]`.
- Authentication via the `X-CMC_PRO_API_KEY` request header. A `CMC_PRO_API_KEY` query parameter
  is also accepted, and the docs call it less secure. RWA Lens uses only the header
  `[VERIFIED: https://coinmarketcap.com/api/documentation/guides/authentication]`.
- Every response is `{ "data": ..., "status": { ... } }`. `status.timestamp`,
  `status.error_code`, `status.error_message`, `status.elapsed` and `status.credit_count` are
  required. `status.error_code` is typed `integer | string`, so a code such as `"4001"` can
  arrive as a string. `status.credit_count` is 0 for errors
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/~schemas]`.
  `src/normalize.ts` `apiErrorCode` treats any non-zero number or any string other than `"0"`
  as an error.
- Credits are charged only for HTTP 200 responses
  `[VERIFIED: https://coinmarketcap.com/api/documentation/guides/authentication]`.
- All eight RWA endpoints list the Basic, Builder, Startup, Growth, Professional and Enterprise
  plans `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets]`.

## Verified: endpoints and the fields the normalizer reads

Paths and parameters come from `REF`. Item field names come from the example responses on `REF`.
The schema table types the item arrays only as `object[]`, so the normalizer keeps tolerant
fallbacks for every field below.

| Endpoint | Path | Fields read by `src/normalize.ts` | Tag |
|----------|------|-----------------------------------|-----|
| RWA ID map | `GET /v5/real-world-assets/map` | `data.rwa_assets[].rwa_id`, `.name`, `.symbol`, `.slug`, `.asset_type`, `.rwa_rank`, `.has_tokens`; `data.total_size`, `data.has_more` | `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#rwa-id-map]` |
| Metadata | `GET /v5/real-world-assets/info` | `data.rwa_assets[].rwa_id`, `.name`, `.symbol`, `.slug`, `.asset_type`, `.rwa_rank`, `.has_tokens` | `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#metadata-3]` |
| RWA list | `GET /v5/real-world-assets/assets/list` | as the ID map, plus `.average_tokenized_price`, `.tokenized_market_cap`, `.tokenized_volume_24h`, `.last_updated`, `.quotes[]` | `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#rwa-list]` |
| Quotes latest | `GET /v5/real-world-assets/quotes/latest` | `data.rwa_assets[].rwa_id`, `.average_tokenized_price`, `.tokenized_market_cap`, `.tokenized_volume_24h`, `.last_updated`, `.quotes[].symbol` (USD preferred) | `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#quotes-latest-5]` |
| Quotes historical | `GET /v5/real-world-assets/quotes/historical` | `data.rwa_assets[].rwa_id`, `.quotes[].timestamp`, `.quotes[].average_tokenized_price`, `.quotes[].tokenized_volume_24h`, `.quotes[].convert_symbol` | `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#quotes-historical-4]` |
| Market pairs | `GET /v5/real-world-assets/market-pairs/list` | `data.rwa_id`; `data.market_pairs[].market_id`, `.market_pair`, `.category`, `.exchange.name`, `.market_pair_base.symbol`, `.market_pair_quote.symbol`, `.quotes[].price`, `.quotes[].volume_24h`, `.quotes[].last_updated`, `.exchange_reported_quotes.price`, `.exchange_reported_quotes.volume_24h_quote`, `.exchange_reported_quotes.last_updated` | `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#market-pairs]` |
| Issuers list | `GET /v5/real-world-assets/issuers/list` | `data.issuers[].issuer_id` (24 hex characters, a string), `.name`, `.website`, `.num_tokens` | `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#issuers-list]` |
| Issuer | `GET /v5/real-world-assets/issuers` | `data.issuer_id`, `data.name`, `data.website`, `data.num_tokens` | `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#issuer]` |

Request rules the client follows, all from `REF`:

- `quotes/latest`, `quotes/historical`, `info` and `market-pairs/list` take an identifier
  (`rwa_id`, `rwa_slug` or `symbol`), one identifier type per request. `market-pairs/list` takes
  exactly one asset. RWA Lens therefore calls these per `rwa_id`
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets]`.
- `limit` has a maximum of 250 on `map`, `assets/list`, `market-pairs/list`, `issuers/list` and
  `issuers`. `CmcClient` clamps to 250
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets]`.
- `quotes/historical` accepts `time_start`, `time_end`, `count` (1 to 10000, default 10 unless
  both times are given) and `interval` (default `daily`). A request is capped at 10,000 data
  points, history starts no earlier than 2020-01-01, and a request beyond the plan window
  returns HTTP 403 with error code 1014
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#quotes-historical-4]`.
- The documented daily lookback is one year on Basic, three years on Builder and from 2020 on
  Startup and above. `5m` to `45m` intervals are Enterprise only
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#quotes-historical-4]`.
- `market-pairs/list` sorts by `volume_24h` or `price`, default `volume_24h` descending
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets#market-pairs]`.
- Documented cache windows: 30 seconds for map, info, issuers list and issuer; 1 minute for
  assets list and market pairs; 60 seconds for quotes latest; 5 minutes for quotes historical.
  The client cache default of 45 seconds sits inside that range
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets]`.
- Documented credit cost: 1 credit per 250 assets or market pairs returned (rounded up) for
  list, info, quotes latest and market pairs; 1 credit per 100 data points for quotes
  historical; 1 credit per request for the two issuer endpoints
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets]`.

## Observed live

The human ran `npm run rwa -- record --out fixtures/live` with a real key, first at
2026-11-26T17:33:42Z (one asset) and again at 2026-11-26T17:51:18Z (five assets). The
coordinator re-ran the same command at 2026-11-30T05:22:30Z after the DoraHacks registration. The
raw responses in `fixtures/live/` are from that third run, and every figure below was re-checked
against it.

- Seven of eight endpoints answered HTTP 200 in both runs: map, info, assets/list,
  quotes/latest, quotes/historical, issuers/list and issuers
  `[VERIFIED: local file fixtures/live/manifest.json]`.
- `market-pairs/list?rwa_id=1` answered HTTP 403 in all three runs, with `error_code` `"1006"`, the
  message "Your API Key subscription plan doesn't support this endpoint." and `credit_count` 0
  `[VERIFIED: local file fixtures/live/market-pairs.json]`. This contradicts the reference
  page, which lists market pairs on every plan. Which plan the key is on is `[UNKNOWN]`, but the
  CoinMarketCap account behind it showed the Basic plan (Free: 60+ data endpoints, 15k call credits
  per month) on 2026-11-30, and the event's free Startup tier is granted by CoinMarketCap by hand
  after the DoraHacks registration
  `[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail]`. Until that upgrade
  lands, the lens has no market pairs and works from the per-issuer token prices in `tokens[]`.
- `status.error_code` arrives as the string `"0"` on success, not the number 0
  `[VERIFIED: local file fixtures/live/quotes-latest.json]`.
- Comma-separated `rwa_id` values, sent URL-encoded as `rwa_id=1%2C3%2C7%2C2%2C4`, are accepted
  by info, quotes/latest and quotes/historical `[VERIFIED: local file fixtures/live/manifest.json]`.
- Credits per request in `status.credit_count`: assets/list 1, map 0, info 1 (5 assets),
  quotes/latest 1 (5 assets), quotes/historical 5 (5 assets x 90 points), market pairs 0
  (error), issuers/list 1, issuers 1; 10 in total
  `[VERIFIED: local file fixtures/live/manifest.json]`. The ID map is free in practice and
  history matches the documented 1 credit per 100 data points.
- Every field the normalizer reads on those seven endpoints was present with the documented
  name and nesting, and no fallback spelling was needed
  `[VERIFIED: local file fixtures/live/quotes-latest.json]`,
  `[VERIFIED: local file fixtures/live/quotes-historical.json]`,
  `[VERIFIED: local file fixtures/live/assets-list.json]`,
  `[VERIFIED: local file fixtures/live/issuers-list.json]`.
- `quotes/latest` returns `tokens[]` per asset with `symbol`, `name`, `price`, `crypto_id`,
  `issuer_id`, `issuer_name`, `market_cap` and `volume_24h`. `tradfi_markets[]` is empty for Gold
  and holds one underlying-market entry for each of the four stocks
  `[VERIFIED: local file fixtures/live/quotes-latest.json]`.
- Token counts: GOLD 7, AAPL 10, MSFT 10, NVDA 9, GOOGL 11. The Dinari token of each stock
  (AAPL.D, MSFT.D, NVDA.D, GOOGL.D) has `price`, `market_cap` and `volume_24h` all `null`
  `[VERIFIED: local file fixtures/live/quotes-latest.json]`. The lens keeps such tokens and
  reports them as "without a price" instead of dropping them.
- Tokens of the same asset can be priced in different units. For Gold, PAXG, XAUt, XAUM, XAUT0
  and XAU were near 3,560 USD and CGO and VNXAU near 114 USD, about 1/31.1 of that
  `[VERIFIED: local file fixtures/live/quotes-latest.json]`. Reading those as per troy ounce
  and per gram is `[ASSUMPTION]` from the ratio. This is why dispersion excludes prices more
  than 2x away from the highest-volume quote.
- `assets/list?limit=10` returned 10 rows with `total_size` 7942 (the first run returned 9
  rows for the same request). `map?limit=10` returned 10 rows with `total_size` 7811.
  `issuers/list?limit=10` returned 10 rows with `total_size` 25
  `[VERIFIED: local file fixtures/live/assets-list.json]`,
  `[VERIFIED: local file fixtures/live/map.json]`,
  `[VERIFIED: local file fixtures/live/issuers-list.json]`.
- `quotes/historical` returned 90 daily points per asset under `data.rwa_assets[].quotes[]`
  with `convert_symbol` USD `[VERIFIED: local file fixtures/live/quotes-historical.json]`.
- NVDA's tokenized series moved -11.5% on 2026-11-21 and +19.7% on 2026-11-24, which drives its
  46.76% maximum drawdown `[VERIFIED: local file fixtures/live/quotes-historical.json]`. Whether
  that tracks the stock or is a tokenized-price dislocation is `[UNKNOWN]`.

## Verified: the problem statement

- CoinMarketCap Academy lists, among RWA risks, that fractionalization "could disconnect token
  values from tangible backing during market volatility", that real-world assets are "less liquid
  and harder to liquidate than on-chain assets", and custody and regulatory risk. Dispersion,
  concentration and liquidity in RWA Lens measure the first two directly
  `[VERIFIED: https://coinmarketcap.com/academy/article/real-world-assets-rwa-bridging-the-gap-between-defi-and-tradfi]`.
  The page shows "last updated 3yr ago", so the absolute publish date is `[UNKNOWN]`.
- Definition used in the README: RWAs are off-chain assets tokenized and brought on-chain
  `[VERIFIED: https://coinmarketcap.com/academy/glossary/real-world-assets-rwas]`.

## Verified: competition and environment

- The competition criteria used in `RUBRIC.md`: works 30, usefulness 25, interesting API use
  20, code quality and documentation 15, presentation 10, plus the required deliverables of a
  public repository, a working demo or screen recording, the API endpoints named explicitly,
  visible evidence of a real API call, a short note on what the API made possible and where it
  got in the way, one selected track and a `#BuildwithCMC` post
  `[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail]`.
- The Real World Assets track carries the same weights, and lists the endpoints that matter:
  RWA ID map, RWA info, RWA list, RWA quotes latest, RWA market pairs, issuers list and single
  issuer `[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/tracks]`.
- The event closes `2026-12-09 23:59` UTC, judging runs December 10 to 25 and the results are
  announced December 30 `[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail]`.
- Every participant gets a free Startup-tier plan for the event window, granted after the
  DoraHacks registration asks for the email address on the CoinMarketCap account, on the key of
  that existing account
  `[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail]`.
- Local toolchain versions: Node v22.23.4, npm 10.9.9 `[VERIFIED: local environment]`.
- The DoraHacks lines above were re-read on 2026-11-30: 47 builds, 224 hackers, 9 days left before
  the deadline, and the same requirements and track weights
  `[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail]`.

## Verified: `/v5/cryptocurrency/ohlcv/historical` (per-token integrity metric)

Read on 2026-11-30 from the Cryptocurrency category page on `coinmarketcap.com`
`[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency]`, the
`#ohlcv-historical` section specifically.

- The HANDOFF brief named this endpoint `/v2/cryptocurrency/ohlcv/historical`. The current,
  documented path is `GET /v5/cryptocurrency/ohlcv/historical`; the `/v2/` path exists only on the
  deprecated-endpoints page, which was not read
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency]`.
  `src/cmc-client.ts` calls the `/v5/` path.
- Request: `id` (one numeric CMC crypto id, matching the `crypto_id` field already read from
  `quotes/latest` `tokens[]`) or `slug`, one of the two; `interval` is required, one of `15m`,
  `1h`, `4h`, `1d`, `1w`, `1M` (no default); `count` defaults to 10, minimum 1, maximum 10000;
  `time_start`/`time_end` are optional and inclusive; `convert_id` defaults to `2781` (USD).
  `symbol`, `convert` and `time_period` are rejected with HTTP 400 rather than ignored
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency]`.
- Response: `data` is a top-level array of candles, oldest first, not keyed by id. Each candle is
  a 10-element positional array: open, high, low, close, volume, market cap, openTime, highTime,
  lowTime, closeTime (ISO 8601 UTC, end of period). There is no `quote.USD` object; the currency
  is whichever `convert_id` was sent and is not echoed back
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency]`.
  `src/normalize.ts` `normalizeOhlcvCandles` reads exactly this shape and drops a row that is not
  a 10-element array or whose `close`/`closeTime` is missing.
- Credit cost: 1 credit per 100 candles returned, rounded up; a request returning no candles costs
  0 `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency]`. A
  30-day request per token therefore costs 1 credit per priced token, so comparing N priced
  tokens of an asset costs N credits; `npm run rwa -- integrity` is deliberately a separate
  command, not folded into `lens`/`demo`, so it never spends credits without being asked.
- History limits by plan: Startup gets daily history from 2010 (intraday limited to 1 month);
  Basic and Builder have no stated limit for this endpoint on the page read
  `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency]`.
- `[UNKNOWN]`: whether `id` accepts a comma-separated list of crypto ids the way the RWA
  endpoints accept comma-separated `rwa_id`; the page's example used one id, and this was not
  tested against the live API. `src/cmc-client.ts` sends one id per call.
- No live capture of this endpoint exists yet: `fixtures/live/` has no `ohlcv/` subdirectory.
  `npm run rwa -- integrity --asset <rwa_id>` with a real key is the exact command to capture one;
  until then every `integrity` run against `fixtures/live` reports every token
  `not-enough-history` and the demo/lens/compare paths are unaffected because this metric is not
  wired into them `[VERIFIED: local file fixtures/live/manifest.json]`.

## Assumptions

- When market pairs are unavailable or empty, the tokenized versions in `quotes/latest`
  `tokens[]` are a fair stand-in for venues: dispersion becomes the price gap between issuers'
  tokens and concentration becomes dependence on one issuer's token `[ASSUMPTION]`.
- A price more than 2x away from the highest-volume quote is a different unit, not a real
  price gap `[ASSUMPTION]`.

- The `quotes[]` entry with `symbol: "USD"` is the right per-pair price when present, then
  `exchange_reported_quotes`. The reference shows both, but not which one CoinMarketCap uses for
  its own aggregates `[ASSUMPTION]`.
- `quotes[].volume_24h` inside a market pair is in the converted currency (USD by default)
  `[ASSUMPTION]`.
- `market_id` is unique per market pair across assets `[ASSUMPTION]`.
- `last_updated` and `timestamp` are ISO 8601 strings. The normalizer also accepts Unix seconds
  and milliseconds `[ASSUMPTION]`.
- Daily history is annualized with `sqrt(365)` because tokenized assets trade every day on-chain;
  the underlying may trade on fewer days `[ASSUMPTION]`.
- The composite risk weights (dispersion 0.30, concentration 0.20, freshness 0.15, volatility
  0.25, liquidity 0.10) and the clamp points (0.20 coefficient of variation is severe, 300
  seconds is stale, 1,000,000 daily volume is liquid) are design choices, not measurements
  `[ASSUMPTION]`.
- The fixtures under `fixtures/` are synthetic. Their structure follows the documented example
  responses. Every name, id and number in them is invented `[ASSUMPTION]`.
- The per-token integrity metric's deviation threshold (5% away from the peer median close on a
  given day) and minimum history (10 daily closes before a token is scored instead of reported
  `not-enough-history`) are design choices, not measurements, exactly like the composite risk
  weights `[ASSUMPTION]`. The peer median is computed across all tokens priced that day,
  including the token being checked, not a leave-one-out median `[ASSUMPTION]`.

## Unknown

- Whether `market-pairs/list` payloads match the documented example; the endpoint answered
  403 on the recording key `[UNKNOWN]`.
- Whether the Startup-tier upgrade for hackathon participants unlocks market pairs
  `[UNKNOWN]`.
- The full `interval` enum for quotes historical; the reference text was truncated `[UNKNOWN]`.
- `status.notice` and `status.total_count` appear in examples but not in the schema table
  `[UNKNOWN]`.
- Error code tables and HTTP 429 behaviour; the rate-limit guide was not read `[UNKNOWN]`.
- How many market pairs the live API returns for an asset `[UNKNOWN]`.
- The exact definition of the competition's "interesting API use" beyond the published weights
  `[UNKNOWN]`.
