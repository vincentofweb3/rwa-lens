# Landscape: other Real World Assets track entries

Read on 2026-11-30 by fetching each site directly. All three URLs answered HTTP 200 with no
redirects `[VERIFIED: https://rwa-parity.vercel.app/]`,
`[VERIFIED: https://wrapwise.samimi.xyz/]`, `[VERIFIED: https://kyrionym.unitynodes.com/]`. The
fetch returns the page as converted text, not a guaranteed verbatim DOM dump, and a
client-rendered page can show a loading placeholder in that capture rather than live figures;
that limit is noted per entry below. This file states what each page shows, not what its source
code does, because the source was not read.

## RWA Parity — `https://rwa-parity.vercel.app/`

- **What it does.** Describes itself as an "Institutional RWA Intelligence Terminal": an RWA
  screener, a BTC/ETH correlation matrix, a surveillance watchlist with alerts, a dual-compare
  workspace, a portfolio exposure analyzer, an issuer directory and a provenance/quota panel
  `[VERIFIED: https://rwa-parity.vercel.app/]`.
- **CoinMarketCap endpoints.** The footer credits "POWERED BY COINMARKETCAP PRO API (v5 RWA · v4
  DEX · v2 QUOTES/OHLCV · v3 F&G)" and names `/v1/key/info` as a live check in its provenance
  panel `[VERIFIED: https://rwa-parity.vercel.app/]`. It is the only one of the three that names a
  DEX endpoint and a Fear & Greed endpoint alongside the RWA family.
  `[UNKNOWN]` which specific RWA or OHLCV paths, beyond those four families.
- **Methodology.** A "Methodology" link exists in the nav; its content was not fetched, so
  whether it explains formulas is `[UNKNOWN]`. The landing text names "14d/30d/90d date-aligned
  CMC daily return correlations" and "issuer concentration (HHI)" without showing the formula on
  the page itself `[VERIFIED: https://rwa-parity.vercel.app/]`.
- **Per-number evidence.** The page claims "cryptographic SHA-256 proofs" and "source timestamps
  tracked per group," but in this capture no data had rendered: the screener showed "Initializing
  CoinMarketCap RWA feed…", "Showing 0 groups" and "0 SHOWN," so no actual receipt or number could
  be checked against that claim `[VERIFIED: https://rwa-parity.vercel.app/]`.
- **What is not visible in this capture.** No rendered figures, no formula text on the landing
  page, and the claimed SHA-256 proofs could not be confirmed one way or the other.

## WrapWise — `https://wrapwise.samimi.xyz/`

- **What it does.** "Find the fairest wrapper": a user searches one asset (NVDA, Gold, SPY, AAPL
  or TSLA) and an amount, and the tool compares every wrapper of that asset to find the cheapest,
  fairest one `[VERIFIED: https://wrapwise.samimi.xyz/]`.
- **CoinMarketCap endpoints.** The footer lists four: `GET /v5/real-world-assets/quotes/latest`,
  `GET /v5/real-world-assets/issuers/list`, `GET /v2/cryptocurrency/info`, `GET
  /v5/real-world-assets/map` `[VERIFIED: https://wrapwise.samimi.xyz/]`. It does not list
  `quotes/historical` or `market-pairs/list`.
- **Methodology.** Partly shown: "each wrapper is priced against the CMC aggregate tokenized
  price"; a fairness/liquidity/issuer-strength score is "just those three numbers added," with an
  exclusion rule ("a quote is excluded from Best when 24h volume is under $10,000 or the quote is
  older than 15 minutes") and a note that a volatile premium is "flagged and still eligible." No
  formula or weights for the three sub-scores are shown on the page
  `[VERIFIED: https://wrapwise.samimi.xyz/]`.
- **Per-number evidence.** The footer shows a fetch timestamp and the endpoint list, which is a
  source citation for the page as a whole, but no per-number citation or source link was visible
  on the landing page itself `[VERIFIED: https://wrapwise.samimi.xyz/]`.
- **Figures shown.** "Assets tracked 7811," "Wrappers compared 7," "Issuers covered 25" at
  capture time `[VERIFIED: https://wrapwise.samimi.xyz/]`.
- **What is not visible in this capture.** Sub-score weights, a per-number source link, and the
  behaviour of its linked `/dashboard`, which was not fetched.

## Kyrionym — `https://kyrionym.unitynodes.com/`

- **What it does.** Tells a user whether a tokenized asset they hold, by wallet address (13 EVM
  chains plus Solana) or by symbol, "is really what its name says," giving each tokenized stock,
  ETF or metal token one verdict: same unit, other unit, unreliable price, or stale
  `[VERIFIED: https://kyrionym.unitynodes.com/]`.
- **CoinMarketCap endpoints.** The page's own endpoint log lists seven endpoints it uses — RWA
  map, RWA quotes latest, RWA info, issuers list, single issuer, `/v2/cryptocurrency/ohlcv/historical`,
  `/v2/cryptocurrency/info` — and one it does not, market pairs, citing "403 on our plan"
  `[VERIFIED: https://kyrionym.unitynodes.com/]`. This is the same market-pairs refusal RWA Lens
  recorded; see `docs/FACTS.md`. It names the OHLCV endpoint as `/v2/`, the same path our own
  pre-read brief guessed and which the current CoinMarketCap reference page lists as deprecated in
  favour of `/v5/` `[VERIFIED: https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency]`;
  whether their `/v2/` call still works live is `[UNKNOWN]` to us.
- **Methodology.** The most explicit of the three: a "How it decides" section states five rules
  in plain language, including a 25%-band consensus rule, a day-by-day steadiest-pair comparison
  over 30 days, named unit-conversion ratios (for example 31.1035 grams per troy ounce), an
  "unreliable" rule (off the consensus and jumped more than 25% twice), and a wallet-matching
  rule over 13 chains' public RPCs `[VERIFIED: https://kyrionym.unitynodes.com/]`. The page states
  no rule text for two of its own verdict labels ("stale" and "thin"/"no peers"), which appear
  only as examples.
- **Per-number evidence.** The strongest of the three on this point: each verdict has an evidence
  row, a shareable result URL, and a 30-day chart labelled with its source endpoint. Worked
  examples carry specific values and a capture date ("the audit of 23 Nov 2026")
  `[VERIFIED: https://kyrionym.unitynodes.com/]`. The landing examples are a dated snapshot, not
  confirmed to be a live readout in this capture: the wallet results table appeared empty.
- **Figures shown.** "Tokenized assets 915," "Wrapper tokens 1,820," "With 30 days of history
  751" `[VERIFIED: https://kyrionym.unitynodes.com/]`.

## Comparison

| | What it checks | Endpoints named on the page | Shows its formula | Per-number evidence |
|---|---|---|---|---|
| RWA Parity | Correlation, concentration, screening across many RWAs | v5 RWA, v4 DEX, v2 quotes/OHLCV, v3 F&G, `/v1/key/info` | Named but not shown in this capture | Claimed (SHA-256 proofs), unconfirmed: no data rendered |
| WrapWise | Which wrapper of one asset is fairest, in dollars | quotes/latest, issuers/list, map, `/v2/cryptocurrency/info` | Partly: three named inputs, weights not shown | A fetch timestamp and endpoint list, not a per-number link |
| Kyrionym | Whether a held token matches its peers, unit-adjusted, with a wallet scan | map, quotes/latest, info, issuers/list, issuers, `/v2/cryptocurrency/ohlcv/historical`, `/v2/cryptocurrency/info` | Yes, five rules stated in plain language | Yes: an evidence row and chart per verdict, dated |
| RWA Lens (this entry) | Dispersion, concentration, freshness, volatility and (experimental) per-token integrity, as one risk score with a reason | All eight RWA endpoints plus (experimental) `/v5/cryptocurrency/ohlcv/historical` | Yes: the exact formula string ships in every receipt | Yes: a hashed receipt per metric naming the endpoint, request, formula and inputs, reproducible by command |

This table reflects only what each page showed at fetch time; none of it is a claim about code we
have not read.

## Our differentiators

- **The receipt chain.** Every one of RWA Lens's five core metrics, and the experimental sixth,
  carries a `MetricReceipt`: the endpoint, the exact request parameters, the formula as a string,
  the numeric inputs, and a result, all hashed into one `receiptHash` with `npm run rwa --
  receipts` reproducing it from the same fixture or live call. None of the three pages above show
  a formula and a hash together for every number on screen; Kyrionym comes closest with a dated
  evidence row per verdict, and RWA Parity claims SHA-256 proofs that did not render in this
  capture.
- **An MCP server, not just a page.** RWA Lens exposes `rwa_list_assets`, `rwa_lens`,
  `rwa_compare` and `rwa_metric_explain` over stdio JSON-RPC, so an agent can call the analysis
  directly instead of scraping a rendered page. None of the three sites above describe an MCP
  interface.
- **An honest endpoint-gap note.** `market-pairs/list` answers HTTP 403 on our plan, and we say so
  in the lens output, every affected receipt, and `docs/FACTS.md`, rather than silently
  substituting another source. Kyrionym states the same refusal on its endpoint log; we have not
  found that disclosure on RWA Parity or WrapWise's landing pages (which is not evidence they lack
  it, only that it did not appear in this capture).
