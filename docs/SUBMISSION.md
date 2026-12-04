# Submission package: RWA Lens

Event: Build with CMC: API Hackathon (Plushie)
`[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail]`.

## Status at the time of writing

The repository is public: `https://github.com/vincentofweb3/rwa-lens`.

The live recording in `fixtures/live/` was refreshed on 2026-11-30T05:22:30.973Z with a real key
and covers five assets: Gold, Apple, Microsoft, Nvidia and Alphabet. Seven of eight endpoints
answered HTTP 200. `market-pairs/list` answered HTTP 403, `error_code` 1006, "Your API Key
subscription plan doesn't support this endpoint." `[VERIFIED: local file
fixtures/live/manifest.json]`. The lens falls back to the tokenized versions in `quotes/latest`
when market pairs are unavailable, and says so in the output and in every affected receipt. The
demo's asset catalogue now lists 9 assets (`assets/list`), but the lens analyses the same 5
assets that were recorded with `quotes/latest`, `quotes/historical` and `info`; the document
below does not claim more than that.

An experimental sixth metric, per-token integrity, was added on 2026-11-30 over a different
endpoint family (`/v5/cryptocurrency/ohlcv/historical`). It has no live capture yet and is not
part of the lens shown below; see "Per-token integrity (experimental, no live capture yet)".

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
| Cryptocurrency OHLCV historical | `/v5/cryptocurrency/ohlcv/historical?id=&interval=1d&count=30` | `integrity` (experimental, opt-in, not in `demo`/`lens`) | one request per priced token; per-token integrity against the peer median close |

Paths and parameters: `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets]`,
`[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency]` for OHLCV historical.
The field-level citations are in `docs/FACTS.md`.

## What the API made possible

- Each market pair's own price, 24h volume and `last_updated` come back in a single
  `market-pairs/list` call per asset, so a cross-venue check needs no per-exchange integration.
- Converted quotes and exchange-reported quotes come back side by side, so the lens can fall back
  from one to the other without a second call.
- `quotes/latest` lists every tokenized version of an asset with its issuer, price and 24h
  volume. That alone shows, for example, gold's five per-ounce tokens spread 0.72% apart, and
  Alphabet's ten priced tokens 3.64% apart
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
- `quotes/historical` gives volatility at the asset level only (`average_tokenized_price` across
  all of an asset's tokens blended together), with no per-token breakdown. Checking whether one
  specific wrapper, not the asset as a whole, is drifting from its peers needs a second endpoint
  family entirely: `/v5/cryptocurrency/ohlcv/historical`, keyed by the token's own `crypto_id`,
  one request per token. A brief written before this endpoint was checked named it
  `/v2/cryptocurrency/ohlcv/historical`; the documented, current path is `/v5/`, and its response
  is 10-element positional candle arrays with no `quote.USD` object, a different shape from every
  other endpoint this project calls `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency]`.
- That per-token history costs 1 credit per 100 candles per token, so a per-token integrity check
  across an asset's priced tokens costs one credit per token, not one credit per asset. RWA Lens
  keeps this as a separate, opt-in `integrity` command for exactly that reason, rather than
  folding it into `demo` or `compare`, which would spend credits on every run without being asked.

Sources: `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/real-world-assets]`,
`[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/~schemas]`,
`[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency]`.

## Required deliverables

The list is `[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail]`.

| Deliverable | State | Where |
|-------------|-------|-------|
| Public repository | done | `https://github.com/vincentofweb3/rwa-lens` |
| Working demo or screen recording | done | `https://youtu.be/-8IxOm8jE1o`, recorded 2026-12-04 following the script below |
| API endpoints named explicitly | done | the table above, `README.md` |
| Visible evidence of a real API call | done for 7 of 8 endpoints | `fixtures/live/manifest.json` and the raw bodies next to it; HTTP 200, `credit_count` and `status.timestamp` per call |
| Short note on what the API enabled and where it got in the way | done | the two sections above, `README.md` |
| One selected track | done | Real World Assets |
| `#BuildwithCMC` post on X | done | `https://x.com/vincentDev/status/2128733490245955723` |

Also open, not required by the deliverables list but part of the competition round: a DoraHacks
submission entry (human action, so the submission URL exists to put in the X post), and a live
capture of `/v5/cryptocurrency/ohlcv/historical` behind the new `integrity` command (not built;
see `docs/FACTS.md`). The Vercel deploy of `site/`, listed as open in earlier drafts of this
document, is done — see below.

## The public site (`site/`)

Deployed: `https://rwa-lens-ashen.vercel.app/`. A static page plus one serverless proxy
function, built 2026-11-30, wired together and deployed 2026-12-02 to 2026-12-03.
`https://rwa-lens-ashen.vercel.app/api/lens` was fetched directly and returned HTTP 200 with
`"source":"live"` and 5 real bundles (NVDA 22.72 risk, flagged high-volatility; GOLD 19.24; MSFT
18.89; GOOGL 20.64; AAPL 14.97) `[VERIFIED: https://rwa-lens-ashen.vercel.app/api/lens]` — the
deployment's `CMC_PRO_API_KEY` is live and working.

- `site/index.html`, `site/styles.css`, `site/app.js`: a plain HTML/CSS/vanilla-JS page (no
  framework, no build step) that renders the idea, the metric table (including the experimental
  sixth metric), the risk table of the recorded run, one full receipt chain (the highest-risk
  asset, NVDA at this recording), the endpoint log from the manifest, the API-gap note, and links
  to the repository, the demo video and the X post. On load it tries `fetch('/api/lens')` first;
  if that call succeeds it renders the live (or the function's own recorded-snapshot) response
  and says so in the run badge ("LIVE CALL · via /api/lens just now"). If `/api/lens` is
  unreachable — not deployed yet, or the page opened from a plain static server with no function
  behind it — it falls back to `site/data.json`, a static file generated from the real `npm run
  rwa -- compare` output over `fixtures/live` and `fixtures/live/manifest.json` (not hand-typed),
  and says so plainly in the caption instead of silently showing stale numbers as if they were
  live. The endpoint log section always shows the recorded capture's requests, labelled as such,
  because a live call through the function is not itself logged per-request the way `record` is.
  Serving it statically (for example `npx serve site`, which has no `/api/lens` route) and
  opening it locally exercises exactly this fallback path: all four files (`index.html`,
  `styles.css`, `app.js`, `data.json`) were checked with a local static server returning HTTP
  200, and `data.json` parses to 5 assets with NVDA as the highest-risk focus. The live-call path
  was then confirmed against the real deployment; see below.
- `api/lens.ts`: a Vercel Node serverless function that reads `CMC_PRO_API_KEY` from the
  environment, calls the same `RwaLensService` the CLI uses against the live endpoints, caches
  the result in memory for 60 seconds, and never logs or echoes the key. If the key is absent on
  the deployment it returns the recorded snapshot in `fixtures/live` instead of failing, labelled
  `source: "recorded-snapshot"` with a note saying so. It was type-checked standalone against the
  project's own strict compiler options (`tsc --noEmit --strict --module NodeNext
  --moduleResolution NodeNext`) and passed with no errors. Two real deploy attempts on Vercel
  failed on routing/config, not on this file's code (see the deploy-fix note below for both
  errors and the fix); the third attempt, after the fix, returned live data as shown above.
- The demo video and the X post are embedded, not just linked: the video section holds a
  `youtube-nocookie.com` iframe (the privacy-enhanced embed domain, no extra dependency — an
  iframe needs no script) and the X post section holds the real X widget embed
  (`platform.twitter.com/widgets.js` plus a `blockquote.twitter-tweet`), so a visitor sees the
  actual posted tweet, including any image on it, rather than a paraphrase or a bare link. This
  is the one external script this site loads; everything else is self-contained. `app.js` checks
  four seconds after load whether the blockquote was replaced by the widget's iframe and, if not
  (ad blocker, or X slow to respond), hides the raw blockquote and shows a plain link instead —
  verified with the same `jsdom`-based check as the rest of the page, forcing the no-embed path
  by never letting the widget script load and confirming the fallback link appears.
- `site/**` and `api/**` were added to `eslint.config.js`'s ignore list because they sit outside
  `tsconfig.json`'s `src/**/*.ts` program and `tsconfig.test.json`'s `tests/**/*.ts` program; the
  type-aware ESLint rules used elsewhere in this repository require every linted file to belong
  to one of those two programs, and `api/lens.ts` belongs to neither (Vercel transpiles it
  independently at deploy time). This is the only change outside `src/`, `tests/`, `fixtures/`,
  `docs/` and `site/` made in this pass.

The function lives at the project root, `api/lens.ts`, not inside `site/`: Vercel's zero-config
detection only turns files under a top-level `api/` directory into Serverless Functions,
regardless of `outputDirectory`. An earlier version of this file put the function at
`site/api/lens.ts` and declared it in `vercel.json`'s `functions` map; the actual deploy failed
twice before this was corrected — first `[invalid_function] Function must contain at least one
property` (an empty `{}` config object is rejected; fixed by adding `maxDuration`), then
`[unused_function] The pattern "site/api/lens.ts" ... doesn't match any Serverless Functions
inside the api directory` (confirming the path requirement above). Both were real deploy errors
observed on Vercel, not predicted ones. `vercel.json` now declares `api/lens.ts` with
`maxDuration` and `includeFiles: "fixtures/live/**"` — the latter because Vercel's file tracer
does not reliably bundle files reached only through a runtime-constructed path
(`fs.readFile(join(process.cwd(), ...))`), which is how the recorded-snapshot fallback reads
`fixtures/live/*.json`; without `includeFiles` that fallback could 502 on a real deployment even
though it works in every local check. `outputDirectory: "site"` is unaffected by any of this and
still serves the static page from `site/`.

Human action to deploy (either the CLI below, or the Vercel dashboard's "Import Project" with
the GitHub repo — root directory left at the repo root, not `site/`, and `CMC_PRO_API_KEY` added
under Environment Variables):

```bash
npm install -g vercel   # once
cd 02-cmc-rwa-lens
vercel link             # once, creates/links the Vercel project
vercel env add CMC_PRO_API_KEY   # paste the key; this project's Vercel environment, not git
vercel --prod
curl https://<your-deployment>/api/lens   # should return live or recorded-snapshot JSON, never the key
```

What the site shows without a deployed function: the static page is still fully readable on its
own (open `site/index.html` through any static server; `/api/lens` 404s or errors there,
`app.js` catches that and falls back to the pre-generated `data.json`, so no function call is
needed to see the recorded run). On the real deployment the live call succeeds instead, as shown
above.

Two more fixes made alongside the deploy, after the question came up of whether the site simply
looked unfinished because the live key wasn't working (it was working; see above):

- `RwaLensService.compareAssets`, which `/api/lens` and the CLI's `compare`/`demo` both call, ran
  its assets one at a time in a sequential loop. Five assets at 3 live calls each meant 5
  sequential rounds against a function capped at `maxDuration: 10` in `vercel.json` — a real risk
  of an occasional timeout on a cold start, not merely a theoretical one. Changed to `Promise.all`
  (order-preserving regardless of completion order; the existing test suite catches an ordering
  regression and stayed green).
- `site/app.js`'s failure path only ever updated a caption line, never the run badge, so any
  error left the badge frozen on its initial "loading…" text with empty tables and no visible
  sign anything had gone wrong — a bad look for a judge regardless of cause. Added a real loading
  spinner and a red "COULD NOT LOAD" badge state that now actually fires. Verified with a real
  DOM (`jsdom`, installed with `--no-save` and removed again, never touching `package.json`)
  under three mocked `fetch` scenarios: the recorded-snapshot fallback, a live bundle, and a
  total failure — all three rendered correctly, including the new error state.

## Per-token integrity (experimental, no live capture yet)

Added 2026-11-30. A sixth metric, kept out of `composite_risk` and out of `demo`/`lens`/`compare`:
for every priced token of an asset, pull up to 30 daily closes from
`/v5/cryptocurrency/ohlcv/historical` and flag the days a token's close leaves the level its
peers agree on (more than 5% from the peer median close that day), naming the weekday/weekend
split, and reporting `not-enough-history` instead of inventing a value for a token with fewer
than 10 closes.

```bash
npm run rwa -- integrity --asset <rwa_id> [--fixture <dir>] [--days 30] [--json]
```

It is a separate command on purpose: one `/v5/cryptocurrency/ohlcv/historical` request per priced
token costs 1 credit, so it is never called by `demo` or `compare` without being asked. No live
capture of this endpoint exists yet; running it against `fixtures/live` today reports every token
`not-enough-history` and says so, which is the honest result, not a fabricated one. Details,
citations and the exact field mapping are in `docs/FACTS.md`; the computation, receipt,
explanation entry and tests are `src/token-integrity.ts`, `src/receipts.ts`
(`buildTokenIntegrityReceipt`), `src/service.ts` (`explain()`), `tests/token-integrity.test.ts`.

## Commands the human must run

```bash
cd 02-cmc-rwa-lens
npm install
# put CMC_PRO_API_KEY=<your key> in 02-cmc-rwa-lens/.env (git-ignored), or export it
npm run rwa -- record --out fixtures/live
cat fixtures/live/manifest.json
npm run rwa -- demo
npm run rwa -- integrity --asset 2   # optional, experimental, spends 1 credit per priced token
npm run build && npm test && npm run lint && npm run typecheck
```

`record` exits non-zero if any endpoint failed or was skipped, and the manifest keeps the HTTP
status, `error_code` and `error_message` of each failure. Do not edit the recorded files. To pin
a different asset or issuer, add `--asset <rwa_id>` or `--issuer <issuer_id>`.

Credit spend: the five-asset recording used 10 credits for 8 requests. The map and the 403
were free, and history cost 5 credits for 450 points
`[VERIFIED: local file fixtures/live/manifest.json]`. The first, one-asset recording used 6.

## Demo script (target length about 2:10)

The timings are a plan for the recording, not a measurement `[ASSUMPTION]`. Ordered to show the
autonomous check happen first, then prove the mechanism behind it — so the viewer watches the
claim happen before being told how, instead of only hearing the pitch line.

| Time | Screen | Say |
|------|--------|-----|
| 0:00 to 0:12 | README title | "A tokenized asset can show one price and still trade at three. Watch RWA Lens check that live, right now, with nobody touching anything." |
| 0:12 to 0:35 | Open `https://rwa-lens-ashen.vercel.app/` | Let the badge go from the loading spinner to "LIVE CALL &middot; via /api/lens just now" and the risk cards populate on their own. Say plainly: this just made a real CoinMarketCap API call the instant the page loaded, with no command typed. |
| 0:35 to 0:55 | `cat fixtures/live/manifest.json` | Point at the request URLs, HTTP 200, `credit_count` and the capture time &mdash; the same kind of call the site just made. Say plainly that market pairs answered 403 on this plan and the lens fell back to issuer tokens. |
| 0:55 to 1:15 | `npm run rwa -- explain` | "Here's exactly how it just decided that." Read the five formulas straight from the code &mdash; the mechanism behind what you watched happen automatically a moment ago. |
| 1:15 to 1:45 | `npm run rwa -- demo --pace 1500` | Let the five sections scroll. At Gold, point at "2 excluded as a different unit": per-gram tokens next to per-ounce ones. At the ranking, NVDA is first because its tokenized price series is the most volatile. |
| 1:45 to 2:00 | `npm run rwa -- receipts --asset 2 --fixture fixtures/live --now 2026-11-30T05:22:30.973Z` | The receipt hash printed matches the one on screen &mdash; the number is reproducible, not asserted. |
| 2:00 to 2:10 | Repository URL and site URL | "Library, CLI, MCP server and a live site. Endpoints and receipts are in the README." |

Two things to have ready before recording the 0:12 to 0:35 beat:

- If `CMC_PRO_API_KEY` on the Vercel deployment ever lapses or a cold start times out, `/api/lens`
  falls back to the recorded snapshot and the badge reads "LIVE RECORDING" instead of "LIVE
  CALL". That is still true and still worth showing, but say "recorded run" rather than "watch it
  call the API live" if that is what's on screen; check the badge right before recording.
- If the CLI recording has not been made at all, `npm run rwa -- demo` replays the synthetic
  fixtures and says so on the second line: "SYNTHETIC fixtures in the documented response shape;
  no API call was made". Do not present that run as live.

## X post

Posted: `https://x.com/vincentDev/status/2128733490245955723`
`[VERIFIED: https://x.com/vincentDev/status/2128733490245955723]`. It is embedded live on the
site itself (see "The public site" above) via X's own widget, so it renders exactly what is
actually posted, including any image on the post, rather than a paraphrase.

The `@CoinMarketCap` handle was checked by the human and is correct
`[VERIFIED: checked on X by the human, 2026-12-04]`. The NVDA drawdown was left out on purpose:
its series has a -11.5% day followed by a +19.7% day, and whether that tracks the stock is
`[UNKNOWN]`.

Sources for the numbers: 5 assets and 41 priced tokens (5 + 9 + 9 + 8 + 10 compared, plus 2
excluded and 4 without a price) and the 0.72% gold spread come from `npm run rwa -- demo` on
`[VERIFIED: local file fixtures/live/quotes-latest.json]`.

## Live results (recording of 2026-11-30T05:22:30.973Z)

From `npm run rwa -- demo` on `fixtures/live`, evaluated at the recording time
`[VERIFIED: local file fixtures/live/quotes-latest.json]`,
`[VERIFIED: local file fixtures/live/quotes-historical.json]`:

| Rank | Asset | Risk | Tokens compared | Spread | Top issuer share | 90-day max drawdown | Flags |
|------|-------|------|-----------------|--------|------------------|---------------------|-------|
| 1 | NVDA | 20.83 | 8 (1 without a price) | 0.18% | 29.22% | 46.76% | high-volatility |
| 2 | MSFT | 18.43 | 9 (1 without a price) | 1.93% | 62.72% | 12.16% | none |
| 3 | GOLD | 17.81 | 5 (2 excluded as a different unit) | 0.72% | 64.57% | 21.08% | mixed-denominations |
| 4 | GOOGL | 17.45 | 10 (1 without a price) | 3.64% | 38.17% | 25.49% | none |
| 5 | AAPL | 13.05 | 9 (1 without a price) | 1.27% | 35.25% | 5.74% | none |

All five quotes were 19 seconds old at the recording time. Receipt hashes change if the receipt
format changes; re-run the demo for the current ones. (The 2026-11-26 recording of the same five
assets ranked NVDA, GOLD, GOOGL, MSFT, AAPL with slightly different numbers; both are real live
captures, taken four days apart, and the ranking of MSFT and GOLD swapped between them.)

Still `[UNKNOWN]`:

- Whether market pairs answer once the Startup-tier upgrade applies.
- Whether `/v5/cryptocurrency/ohlcv/historical` accepts a comma-separated `id` list; see
  `docs/FACTS.md`.
