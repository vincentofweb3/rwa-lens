# Submission package: RWA Lens

Event: Build with CMC: API Hackathon (Plushie)
`[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail]`.

## Status at the time of writing

The live recording in `fixtures/live/` ran on 2026-11-26T17:51:18Z with a real key and covers
five assets: Gold, Apple, Microsoft, Nvidia and Alphabet. Seven of eight endpoints answered HTTP
200. `market-pairs/list` answered HTTP 403, `error_code` 1006, "Your API Key subscription plan
doesn't support this endpoint." `[VERIFIED: local file fixtures/live/manifest.json]`. The lens
falls back to the tokenized versions in `quotes/latest` when market pairs are unavailable, and
says so in the output and in every affected receipt.

## Selected track

Real World Assets, and only that track
`[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/tracks]`.

## One-line pitch

A tokenized asset's price is only as good as the venues and issuers behind it. RWA Lens checks
that price for disagreement between venues or between issuers' tokens, dependence on one of
them, stale quotes, volatility and thin volume. Each number it reports comes with a hashed
receipt naming the CoinMarketCap endpoint, request and formula it was computed from.

## Endpoints used

All paths are on `https://pro-api.coinmarketcap.com` and use the `X-CMC_PRO_API_KEY` header
`[VERIFIED: https://coinmarketcap.com/api/documentation/guides/authentication]`.

| Endpoint | Path | Used by | Purpose |
|----------|------|---------|---------|
| RWA list | `/v5/real-world-assets/assets/list` | `list`, `record`, MCP `rwa_list_assets` | asset catalogue and the asset picked for recording |
| RWA quotes latest | `/v5/real-world-assets/quotes/latest?rwa_id=` | `lens`, `compare`, `receipts`, `record` | asset identity; `tokens[]` per issuer for dispersion, concentration and freshness when market pairs are unavailable |
| RWA market pairs | `/v5/real-world-assets/market-pairs/list?rwa_id=` | `lens`, `compare`, `receipts`, `record` | per-venue price, volume and `last_updated` when the plan allows it (403 on the recording key) |
| RWA quotes historical | `/v5/real-world-assets/quotes/historical?rwa_id=&interval=daily&count=90` | `lens`, `compare`, `receipts`, `record` | daily `average_tokenized_price`: volatility and drawdown |
| RWA ID map | `/v5/real-world-assets/map` | `record` | evidence capture |
| RWA info | `/v5/real-world-assets/info?rwa_id=` | `record` | evidence capture |
| Issuers list | `/v5/real-world-assets/issuers/list` | `record` | evidence capture, issuer picked for recording |
| Single issuer | `/v5/real-world-assets/issuers?issuer_id=` | `record` | evidence capture |

Paths and parameters: `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets]`.
The field-level citations are in `docs/FACTS.md`.

## What the API made possible

- Each market pair's own price, 24h volume and `last_updated` come back in a single
  `market-pairs/list` call per asset, so a cross-venue check needs no per-exchange integration.
- Converted quotes and exchange-reported quotes come back side by side, so the lens can fall back
  from one to the other without a second call.
- `quotes/latest` lists every tokenized version of an asset with its issuer, price and 24h
  volume. That alone shows, for example, gold's five per-ounce tokens (PAXG, XAUt, XAUM, XAUT0,
  XAU) spread 0.90% apart, and Alphabet's ten priced tokens 2.23% apart
  `[VERIFIED: local file fixtures/live/quotes-latest.json]`.
- History is served at asset level as `average_tokenized_price`, which gives a volatility series
  without stitching venues together. One request returned 90 daily points for all five assets
  `[VERIFIED: local file fixtures/live/quotes-historical.json]`.
- One `rwa_id` space runs across the map, list, quotes and market-pair endpoints, so joins are
  exact.
- `status.credit_count` and `status.timestamp` in every response make a recorded payload
  self-describing evidence.

## Where it got in the way

- `market-pairs/list` answered HTTP 403 (error 1006, plan does not support this endpoint) on the
  recording key, although the reference lists it on every plan
  `[VERIFIED: local file fixtures/live/market-pairs.json]`. The lens had to fall back to
  issuer tokens.
- Tokens of one asset come in different units with no unit field: Gold had per-ounce tokens
  near 3,560 USD next to per-gram tokens near 114 USD. Dispersion has to exclude them by
  ratio, or it reports a fake 3,000% spread
  `[VERIFIED: local file fixtures/live/quotes-latest.json]`.
- Some listed tokens carry no data: the Dinari token of each of the four stocks has `price`,
  `market_cap` and `volume_24h` all `null`
  `[VERIFIED: local file fixtures/live/quotes-latest.json]`. The lens reports them as "without
  a price" rather than silently dropping them.
- `market-pairs/list` takes exactly one asset, so comparing N assets costs N market-pair calls
  plus N history calls. There is no bulk venue view.
- In the schema table, the item arrays are typed only as `object[]`, so field names had to be
  taken from example responses. The live payloads then matched them exactly.
- `status.error_code` is `integer | string`, and live responses send the string `"0"` on
  success. A check that only handles numbers misses string error codes such as `"1006"`; this
  was a real bug in the first version of the client.
- Issuer ids are 24-character hex strings while `rwa_id` is an integer, so the two id spaces need
  different types.
- The ID map page says it costs no credit, but its example response shows `credit_count: 1`.
  The live response reported `credit_count` 0, so the text is right and the example is not
  `[VERIFIED: local file fixtures/live/manifest.json]`.

Sources: `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets]`,
`[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/~schemas]`.

## Required deliverables

The list is `[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail]`.

| Deliverable | State | Where |
|-------------|-------|-------|
| Public repository | open, human action | make the repository public before submitting |
| Working demo or screen recording | demo runs on the live recording; screen recording not made | `npm run rwa -- demo --pace 1500`; script below |
| API endpoints named explicitly | done | the table above, `README.md` |
| Visible evidence of a real API call | done for 7 of 8 endpoints | `fixtures/live/manifest.json` and the raw bodies next to it; HTTP 200, `credit_count` and `status.timestamp` per call |
| Short note on what the API enabled and where it got in the way | done | the two sections above, `README.md` |
| One selected track | done | Real World Assets |
| `#BuildwithCMC` post on X | draft below, not posted | human action |

## Commands the human must run

```bash
cd 02-cmc-rwa-lens
npm install
# put CMC_PRO_API_KEY=<your key> in 02-cmc-rwa-lens/.env (git-ignored), or export it
npm run rwa -- record --out fixtures/live
cat fixtures/live/manifest.json
npm run rwa -- demo
npm run build && npm test && npm run lint && npm run typecheck
```

`record` exits non-zero if any endpoint failed or was skipped, and the manifest keeps the HTTP
status, `error_code` and `error_message` of each failure. Do not edit the recorded files. To pin
a different asset or issuer, add `--asset <rwa_id>` or `--issuer <issuer_id>`.

Credit spend: the five-asset recording used 10 credits for 8 requests. The map and the 403
were free, and history cost 5 credits for 450 points
`[VERIFIED: local file fixtures/live/manifest.json]`. The first, one-asset recording used 6.

## Demo script (target length 2:00)

The timings are a plan for the recording, not a measurement `[ASSUMPTION]`.

| Time | Screen | Say |
|------|--------|-----|
| 0:00 to 0:15 | README title | "A tokenized asset can show one price and still trade at three. RWA Lens checks whether the price deserves trust." |
| 0:15 to 0:35 | `npm run rwa -- explain` | Read the five metrics and their formulas. |
| 0:35 to 0:55 | `cat fixtures/live/manifest.json` | Point at the request URLs, HTTP 200, `credit_count` and the capture time. This is the real-call evidence. Say plainly that market pairs answered 403 on this plan and the lens fell back to issuer tokens. |
| 0:55 to 1:40 | `npm run rwa -- demo --pace 1500` | Let the five sections scroll. At Gold, point at "2 excluded as a different unit": per-gram tokens next to per-ounce ones. At the ranking, NVDA is first because its tokenized price series is the most volatile. |
| 1:40 to 1:55 | `npm run rwa -- receipts --asset 2 --fixture fixtures/live --now 2026-11-26T17:51:18.149Z` | The receipt hash printed matches the one on screen. |
| 1:55 to 2:00 | Repository URL | "Library, CLI and MCP server. Endpoints and receipts are in the README." |

If the recording has not been made, `npm run rwa -- demo` replays the synthetic fixtures and says
so on the second line: "SYNTHETIC fixtures in the documented response shape; no API call was
made". Do not present that run as live.

## Draft X post

```text
Can you trust a tokenized asset's price?

RWA Lens checks every tokenized version of an asset using @CoinMarketCap RWA endpoints. Live run: 5 assets, 41 priced tokens; gold's tokens differ by 0.90%. Every number has a hashed receipt.

<public repository URL>
#BuildwithCMC
```

About 272 characters once the link is in (X counts any link as 23). Replace
`<public repository URL>` before posting. The `@CoinMarketCap` handle is `[ASSUMPTION]`; check
it on X before posting. The NVDA drawdown is left out on purpose: its series has a -11.5% day
followed by a +19.7% day, and whether that tracks the stock is `[UNKNOWN]`.

Sources for the numbers: 5 assets and 41 priced tokens (5 + 9 + 9 + 8 + 10 compared, plus 2
excluded and 4 without a price) and the 0.90% gold spread come from `npm run rwa -- demo` on
`[VERIFIED: local file fixtures/live/quotes-latest.json]`.

## Live results (recording of 2026-11-26T17:51:18Z)

From `npm run rwa -- demo` on `fixtures/live`, evaluated at the recording time
`[VERIFIED: local file fixtures/live/quotes-latest.json]`,
`[VERIFIED: local file fixtures/live/quotes-historical.json]`:

| Rank | Asset | Risk | Tokens compared | Spread | Top issuer share | 90-day max drawdown | Flags |
|------|-------|------|-----------------|--------|------------------|---------------------|-------|
| 1 | NVDA | 20.86 | 8 (1 without a price) | 0.23% | 41.16% | 46.76% | high-volatility |
| 2 | GOLD | 17.06 | 5 (2 excluded as a different unit) | 0.90% | 63.10% | 21.08% | mixed-denominations |
| 3 | GOOGL | 16.02 | 10 (1 without a price) | 2.23% | 40.21% | 25.49% | none |
| 4 | MSFT | 15.17 | 9 (1 without a price) | 1.37% | 46.98% | 12.16% | none |
| 5 | AAPL | 11.83 | 9 (1 without a price) | 0.59% | 39.55% | 5.74% | none |

All five quotes were 7 seconds old at the recording time. Receipt hashes change if the receipt
format changes; re-run the demo for the current ones.

Still `[UNKNOWN]`:

- Whether market pairs answer once the Startup-tier upgrade applies.
- The public repository URL.
