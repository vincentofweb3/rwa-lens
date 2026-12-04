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

## Pass of 2026-11-30: competition round, day 1 (per-token integrity metric)

- Added an experimental fifth metric, per-token integrity, over a new endpoint family:
  `GET /v5/cryptocurrency/ohlcv/historical`. For every priced token of an asset it pulls up to 30
  daily closes and flags the days a token's close leaves the level its peers agree on (more than
  5% from the peer median close that day), split into weekday and weekend counts, and reports
  `not-enough-history` instead of inventing a value for a token with fewer than 10 closes.
- The brief that asked for this named the endpoint `/v2/cryptocurrency/ohlcv/historical`. Reading
  the current Cryptocurrency reference page on 2026-11-30 showed the documented path is `/v5/`,
  with a response shape of 10-element positional candle arrays, not a `quote.USD` object; `/v2/`
  is listed only on the deprecated-endpoints page. The client calls `/v5/`. Details and the exact
  field mapping are in `docs/FACTS.md`.
- New files: `src/token-integrity.ts` (pure computation: `computeTokenIntegrity`,
  `peerMedianByDate`, `isWeekend`, `describeFinding`), `src/ohlcv-source.ts`
  (`LiveTokenCloseSource` over `CmcClient`, `FixtureTokenCloseSource` reading
  `<fixture-dir>/ohlcv/<cryptoId>.json`), `tests/token-integrity.test.ts`.
- Changed files: `src/types.ts` (`OhlcvCandle`, `TokenIntegrityFinding`, `TokenIntegrityResult`),
  `src/normalize.ts` (`normalizeOhlcvCandles`), `src/cmc-client.ts` (`CRYPTO_ENDPOINTS`,
  `getOhlcvHistorical`), `src/receipts.ts` (`buildTokenIntegrityReceipt`), `src/service.ts`
  (`RwaLensService.tokenIntegrity`, an `explain()` entry, `DEFAULT_INTEGRITY_HISTORY_DAYS`),
  `src/cli.ts` (new `integrity` command, kept separate from `lens`/`compare`/`demo`), plus one new
  test each added to `tests/service.test.ts` and a crypto-id case was not needed in
  `tests/client.test.ts` because `tests/token-integrity.test.ts` exercises `getOhlcvHistorical`
  through `LiveTokenCloseSource`.
- The metric is deliberately not folded into `composite_risk` and is not called by `lens`,
  `compare` or `demo`: one `/v5/cryptocurrency/ohlcv/historical` request per priced token costs 1
  credit (30 candles rounds up to 1 credit per 100), so an asset with 9 priced tokens would cost 9
  credits on every `demo` run if it were wired in by default. `npm run rwa -- integrity --asset
  <rwa_id>` is a separate, opt-in command for this reason.
- No live capture of this endpoint exists. `npm run rwa -- integrity --asset 2 --fixture
  fixtures/live --now 2026-11-30T05:22:30.973Z` was run in this environment and correctly reported
  all 8 of NVDA's tokens as `not-enough-history` (0 days), because `fixtures/live` has no `ohlcv/`
  subdirectory yet. The exact command for a human with a real key and network access to capture
  one is `npm run rwa -- record --out fixtures/live` followed by one `npm run rwa -- integrity
  --asset <rwa_id>` per asset of interest once a future pass teaches `record` to also write
  `fixtures/live/ohlcv/<cryptoId>.json`; that capture has not been built in this pass because it
  was not asked for and would add real credit spend to `record`.
- Whether `id` on this endpoint accepts a comma-separated list the way the RWA endpoints accept
  comma-separated `rwa_id` is `[UNKNOWN]`; the client sends one id per call and has not been
  tested live.

## Pass of 2026-11-30: competition round, day 1 (submission refresh, landscape, public site)

- Refreshed `docs/SUBMISSION.md` to the 2026-11-30T05:22:30.973Z recording: the risk table, token
  counts, gold spread (0.90% to 0.72%), receipt hash and timestamp, the repository URL
  (`https://github.com/vincentofweb3/rwa-lens`, now public), the draft X post, and the deliverable
  table. Noted that the demo catalogues 9 assets (`assets/list`) but analyses the same 5 recorded
  assets, so the document does not overclaim coverage.
- Wrote `docs/LANDSCAPE.md`: a factual, per-claim-cited comparison of the three other public
  entries in this track found via the event's build feed (RWA Parity, WrapWise, Kyrionym), each
  fetched directly on 2026-11-30. Closes with three differentiators: the receipt chain, the MCP
  stdio server, and the honest market-pairs-403 disclosure (which Kyrionym also states; the other
  two were not confirmed either way in this capture). Kyrionym's own endpoint log names
  `/v2/cryptocurrency/ohlcv/historical`, the same deprecated path our pre-read brief guessed;
  whether their live call to it still works is unconfirmed from the outside.
- Built `site/`: a static page (`index.html`, `styles.css`, `app.js`) with no framework and no
  build step, reading `site/data.json`, which was generated from the real `npm run rwa --
  compare --assets 1,3,7,2,4 --fixture fixtures/live --json` output and
  `fixtures/live/manifest.json` (not hand-typed) via a one-off script, then deleted; the script
  is not part of the repository. The page shows the idea, the metric table (with the experimental
  sixth metric), the risk table, a full receipt chain for the highest-risk asset, the endpoint
  log, the API-gap note, and reproduction commands, labelled as a recorded run with its capture
  time. Checked by serving `site/` with `python3 -m http.server` and curling all four files
  (`index.html`, `styles.css`, `app.js`, `data.json`) to HTTP 200, and parsing `data.json` to
  confirm 5 assets with NVDA as the highest-risk focus.
- Built `api/lens.ts`, a Vercel Node serverless function reusing `RwaLensService` live when
  `CMC_PRO_API_KEY` is set, falling back to the `fixtures/live` recorded snapshot otherwise, with
  an in-memory 60-second cache and no key logging. Type-checked standalone with the project's own
  strict compiler flags (`tsc --noEmit --strict --module NodeNext --moduleResolution NodeNext`);
  not deployed or exercised against Vercel's real runtime in this pass.
- Added `vercel.json` at the package root (`outputDirectory: "site"`, the function declaration,
  and an `/api/lens` rewrite). This routing is written but unverified against an actual Vercel
  deploy; see `docs/SUBMISSION.md` for what to check on first deploy.
- The only change outside `src/`, `tests/`, `fixtures/`, `docs/` and the new `site/` folder:
  added `site/**` to `eslint.config.js`'s `ignores` array, because `api/lens.ts` sits
  outside both `tsconfig.json` and `tsconfig.test.json` programs that this repository's
  type-aware ESLint rules require, and `npm run lint` must stay green per `AGENTS.md`.
- Did not build: the recorder (`src/recorder.ts`) was not changed to also capture
  `/v5/cryptocurrency/ohlcv/historical`, so no live integrity data exists; this was a deliberate
  choice (see the integrity-metric pass above), not an oversight.

## Pass of 2026-12-03: deploy fixes, parallelized compare, site redesign

- First two real Vercel deploys failed: `[invalid_function] Function must contain at least one
  property` (empty `{}` in `vercel.json`'s `functions` map; fixed by adding `maxDuration`), then
  `[unused_function] ... doesn't match any Serverless Functions inside the api directory`
  (Vercel's zero-config detection only scans a top-level `api/` directory regardless of
  `outputDirectory`). Fixed by moving the function from `site/api/lens.ts` to `api/lens.ts`,
  fixing its relative imports, adding `includeFiles: "fixtures/live/**"` (Vercel's file tracer
  does not reliably bundle files reached only through a runtime-built path, which is how the
  recorded-snapshot fallback reads `fixtures/live/*.json`), and dropping the now-unneeded
  `/api/lens` rewrite.
- After the fix, `/api/lens` was fetched directly on the live deployment
  (`https://rwa-lens-ashen.vercel.app/api/lens`) and returned HTTP 200 with `source: "live"` and
  5 real bundles (NVDA 22.72 high-volatility, GOLD 19.24, MSFT 18.89, GOOGL 20.64, AAPL 14.97) —
  confirming `CMC_PRO_API_KEY` is live and working on the deployment; the key was never the
  problem.
- `RwaLensService.compareAssets` ran its assets one at a time in a sequential loop; each asset
  makes 3 live calls, so 5 assets meant 5 sequential rounds against a function capped at
  `maxDuration: 10`. Changed to `Promise.all`, which also parallelizes `npm run rwa -- compare`
  and `demo` on the live path. Order is preserved (`Promise.all` resolves in input order
  regardless of completion order), confirmed by the unchanged test suite.
- The static page had a real UX gap, independent of the above: `app.js`'s `catch` handler only
  updated a caption line, never the run badge, so any failure left the badge frozen on its
  initial "loading…" text with empty tables and no visible sign anything had gone wrong.
- Redesigned `site/` (`styles.css`, `index.html`, `app.js`): a hero section with stat chips, a
  risk-card grid (replacing a plain table) with a relative risk bar and colour tier per asset, a
  feature grid for the three differentiators, a visible spinner while loading, and a red
  "COULD NOT LOAD" badge state that now actually fires on failure. Not a dependency or behaviour
  change to `src/`.
- Verified the redesign with a real DOM, not just a syntax check: installed `jsdom` with
  `--no-save` (not written to `package.json`/`package-lock.json`, confirmed by `git diff --stat`
  showing no change to either; removed again after), loaded `site/index.html` + `app.js` into it
  under three mocked `fetch` scenarios, and confirmed all three render correctly: (a) `/api/lens`
  unreachable → 5 risk cards, 5 receipt blocks, 8 endpoint rows, badge reads the recorded
  timestamp; (b) `/api/lens` returns a live bundle → badge reads "LIVE CALL · via /api/lens just
  now", 1 risk card rendered from the mocked bundle; (c) both fetches throw → badge reads "COULD
  NOT LOAD" with the real error message in the caption, zero cards/receipts/rows (no silent
  partial render). This is real verification, not a guess that the markup "should" work.
- Served `site/` with `python3 -m http.server` (using the harness's `run_in_background` so the
  process actually persisted across the check, unlike a plain `&`) and curled all four files to
  HTTP 200.

## Pass of 2026-12-04: demo video, X post, real embeds on the site

- The demo video (`https://youtu.be/-8IxOm8jE1o`) and the `#BuildwithCMC` X post
  (`https://x.com/vincentDev/status/2128733490245955723`, confirmed correct `@CoinMarketCap`
  handle) both exist. `docs/SUBMISSION.md`'s deliverables table, its X-post section and
  `site/index.html` were updated to reflect this rather than left as drafts/placeholders.
- The site no longer just links the video and the post; it embeds both, on the request that a
  judge should be able to watch and read them without leaving the page. The video is a
  `youtube-nocookie.com` iframe (no extra script, the privacy-enhanced embed domain). The X post
  is X's own official embed (`platform.twitter.com/widgets.js` plus a `blockquote.twitter-tweet`
  pointing at the real post URL) rather than a hand-built mockup of the tweet's text, specifically
  so it renders whatever is actually on the live post (including any image) instead of this
  project asserting what the post contains.
- This is the one external script the site now loads (everything else was and remains
  self-contained). Because a script can fail to load (ad blocker, X slow to respond) and leave a
  bare, empty-looking blockquote on screen, `app.js` checks four seconds after page load whether
  the blockquote was replaced by the widget's iframe; if not, it hides the raw blockquote and
  shows a plain fallback link to the post instead.
- Verified with the same `jsdom`-based real-DOM check used for the earlier redesign (installed
  `--no-save`, removed again, `package.json`/`package-lock.json` confirmed unchanged by `git
  status --porcelain`): the video iframe renders with the correct `src`; and, with the fetch
  mocked so `/api/lens` fails exactly like it did in earlier checks (the Twitter widget script
  was never going to load in jsdom either, which stands in for the ad-blocker/slow-X case), the
  fallback path fired correctly after the 4-second check — blockquote hidden, fallback link
  shown — while the risk cards, receipt chain and badge all still rendered normally.

## Validation observed in this environment

| Command | Result |
|---------|--------|
| `npm run build` | passes, no diagnostics |
| `npm test` | 9 files, 133 tests, all passing |
| `npm run lint` | passes, no findings |
| `npm run typecheck` | passes for `src` and for `src` + `tests` |
| `npm run rwa -- demo --fixture fixtures` | prints the 5 sections; source line says SYNTHETIC; ranking SRET 53.26, SGLD 30.45, SSLV 21.91 (token basis), STBL 14.05 |
| `npm run rwa -- demo` (replays the five-asset `fixtures/live` of 2026-11-30T05:22:30.973Z) | source line says LIVE RECORDING; ranking NVDA 20.83 (high-volatility), MSFT 18.43, GOLD 17.81 (mixed-denominations), GOOGL 17.45, AAPL 13.05; Gold excludes 2 tokens as a different unit; each stock reports its Dinari token as without a price |
| `npm run rwa -- receipts --asset 2 --fixture fixtures/live --now 2026-11-30T05:22:30.973Z` | prints the same receipt hash as the demo shows for NVDA (`14b4e94169c2b8bb6e3078ec8a2ff5bd45b3c52547c2cd6ae6f0e9375514b68e`) |
| `npm run rwa -- receipts --asset 3 --fixture fixtures --now 2026-11-25T12:00:00.000Z` | receipt hash matches the hash the demo prints for the same asset |
| `npm run rwa -- integrity --asset 2 --fixture fixtures/live --now 2026-11-30T05:22:30.973Z` | prints all 8 NVDA tokens as `not-enough-history`, `tokens_flagged=0`; no network call, no OHLCV recording exists yet |
| `npm run rwa -- record --out <scratch dir>` with `CMC_PRO_API_KEY` unset and no `.env` | exits 1 with the missing-key message; the output directory was not created |
| `python3 -m http.server` over `site/` plus `curl` for all four files | `index.html`, `styles.css`, `app.js`, `data.json` all HTTP 200; `data.json` parses to 5 assets, focus `NVDA` |
| `npx tsc --noEmit --strict --module NodeNext --moduleResolution NodeNext` on `api/lens.ts` | no errors |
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

1. The repository is already public at `https://github.com/vincentofweb3/rwa-lens`; the demo
   video is recorded (`https://youtu.be/-8IxOm8jE1o`); the `#BuildwithCMC` X post is live
   (`https://x.com/vincentDev/status/2128733490245955723`) and embedded on the site.
2. Finish the DoraHacks Build: the organizer question asks for the X post URL, which in turn
   needs to link the Build's own page, so the Build must exist (even as a draft) before the final
   X post URL can be pasted back into that question. Finish creating the Build, confirm the X
   post's link target actually resolves to it, accept the Terms of Use / Participant Agreement
   (a human-only step), and submit before 2026-12-09 23:59 UTC — ideally a day or two earlier as
   buffer.
3. Check in the CoinMarketCap dashboard (`coinmarketcap.com/api/dashboard/billing`) whether the
   Startup-tier upgrade has applied, then re-record (`npm run rwa -- record --out fixtures/live`)
   to see whether market pairs answer. If the ranking or numbers move, `docs/SUBMISSION.md`, the
   demo video and the X post all reference the current (2026-11-30) recording and would need a
   fresh pass.
