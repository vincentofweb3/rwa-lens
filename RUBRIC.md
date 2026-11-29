# Rubric mapping

The event criteria as published: works 30, usefulness 25, interesting API use 20, code quality and
documentation 15, presentation 10 `[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail]`.
The Real World Assets track carries the same weights and lists the endpoint family used here
(RWA ID map, RWA info, RWA list, RWA quotes latest, RWA market pairs, issuers list, single issuer)
`[VERIFIED: https://dorahacks.io/hackathon/coinmarketcap-api-202611/tracks]`.

This maps the design onto those criteria. It states intent, not an achieved score.

## Works (30)

- Five metrics are computed end to end: dispersion, concentration, freshness, volatility and a
  composite score.
- Three interfaces over the same service: a library, a CLI and an MCP stdio server.
- Offline fixtures reproduce the full path, so the submission can be demonstrated without a
  paid key and the CI path does not depend on network access.
- `npm run rwa -- record` captures one real payload per endpoint with a manifest, and
  `npm run rwa -- demo` replays it without a key.
- Evidence receipts are produced for every metric and hashed, so a result can be re-derived and
  compared.

## Usefulness (25)

- The problem is concrete: a tokenized asset quoted on several venues has no single reference
  price until you check dispersion and concentration.
- Every metric answers a decision question: can I trust this price, is one venue dominant, is the
  quote alive, how much does this move, which asset should I look at first.
- `rwa_compare` ranks assets by risk so an agent can triage before spending time on a full
  review.

## Interesting API use (20)

- All eight real-world-assets endpoints are called: the lens uses quotes latest, market pairs
  and quotes historical per `rwa_id`; `record` also captures the ID map, info, list, issuers
  list and single issuer.
- Multi-endpoint composition: per-venue quotes from market pairs feed dispersion, concentration
  and freshness, asset-level history feeds volatility, and latest quotes name the asset.
- The result is exposed as an MCP tool set, which is the shape an agent can consume directly.

## Code quality (15)

- Strict TypeScript, type-aware ESLint, no runtime dependencies, 120 unit tests.
- The normalizer isolates every assumption about the payload shape in one file.
- The metric maths is pure and independently testable, with no I/O in the same function.

## Presentation (10)

- `npm run rwa -- explain` prints the metric table straight from the code.
- The CLI prints a compact lens summary and the receipt hash, so a screen recording shows the
  receipt chain next to the number it explains.
- The README explains the problem before the implementation.

## Known gaps

- Market pairs answered 403 on the recording key, so the live lens runs on the token basis.
  Seven of eight endpoints are confirmed live.
- The MCP server has not been exercised with a third-party MCP client.
