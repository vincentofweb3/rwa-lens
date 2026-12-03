# Traceability

Requirement -> code -> test -> evidence.

| Requirement | Code | Test | Evidence |
|-------------|------|------|----------|
| Authenticated calls use the Pro API key header | `src/cmc-client.ts` | `tests/client.test.ts` | assert `X-CMC_PRO_API_KEY` on the recorded request |
| Responses are cached for the configured window | `src/cache.ts`, `src/cmc-client.ts` | `tests/client.test.ts` | second identical call does not reach fetch |
| Live calls fail loudly without a key | `src/cmc-client.ts` | `tests/client.test.ts` | `MissingApiKeyError` |
| API errors map to one error type | `src/cmc-client.ts`, `src/normalize.ts` | `tests/client.test.ts`, `tests/normalize.test.ts` | `CmcApiError` on 401, on a non-JSON body and on a numeric or string non-zero `error_code` |
| Requests follow the documented RWA parameters | `src/cmc-client.ts` | `tests/client.test.ts`, `tests/service.test.ts` | one `rwa_id` per market-pairs, latest and historical call; `limit` clamped to 250; string `issuer_id` |
| The normalizer reads the documented response shape | `src/normalize.ts` | `tests/normalize.test.ts` | `data.rwa_assets[]`, `data.market_pairs[]` with `quotes[]` and `exchange_reported_quotes`, `data.rwa_assets[].quotes[]` history, `data.issuers[]` |
| Unknown payload shapes do not crash the analyzer | `src/normalize.ts` | `tests/normalize.test.ts` | legacy spellings still read; malformed rows are skipped |
| Price dispersion across venues | `src/analyzer.ts` | `tests/analyzer.test.ts` | mean, spread and coefficient of variation |
| Volume concentration | `src/analyzer.ts` | `tests/analyzer.test.ts` | HHI, top share, effective venue count |
| Quote freshness | `src/analyzer.ts` | `tests/analyzer.test.ts` | age in seconds and the stale flag |
| Historical volatility | `src/analyzer.ts` | `tests/analyzer.test.ts` | log-return deviation, annualization, drawdown, ordering |
| A single triage number | `src/analyzer.ts` | `tests/analyzer.test.ts`, `tests/service.test.ts` | score rises with the components; thin volume raises the liquidity component; thin stale single-venue asset ranks first |
| Anomalies are named, not just scored | `src/analyzer.ts` | `tests/analyzer.test.ts`, `tests/service.test.ts` | `single-market-pair`, `stale-quote`, `concentrated-volume`, `wide-price-dispersion`, `thin-volume` |
| Every metric is traceable to a source | `src/receipts.ts` | `tests/receipts.test.ts`, `tests/service.test.ts` | one receipt per metric, with endpoint, request, formula and inputs; freshness records its evaluation time and threshold; composite records weights and volume |
| Results are reproducible | `src/receipts.ts` | `tests/receipts.test.ts` | receipt hash is stable for identical inputs |
| The service works from fixtures | `src/data-source.ts`, `src/service.ts` | `tests/service.test.ts` | lens and receipts from the fixture directory, receipts cite the fixture file |
| The live path composes three endpoints per asset | `src/data-source.ts`, `src/service.ts` | `tests/service.test.ts` | fake fetch sees `quotes/latest`, `market-pairs/list` and `quotes/historical` for one `rwa_id` |
| A real payload per endpoint can be recorded | `src/recorder.ts`, `src/recording.ts` | `tests/recorder.test.ts` | eight raw bodies plus a manifest with request URL, timestamp, endpoint, HTTP status and credits |
| Recording refuses to run without a key and never writes it | `src/recorder.ts` | `tests/recorder.test.ts` | `MissingApiKeyError` before any request or write; no written file or URL contains the key; an echoed key aborts with `SecretLeakError` |
| Failures stay failed | `src/recorder.ts`, `src/demo.ts` | `tests/recorder.test.ts`, `tests/demo.test.ts` | a 403 keeps its status and `error_code`, dependants are listed as skipped, the command exits non-zero |
| A recording replays without a key | `src/data-source.ts`, `src/demo.ts` | `tests/recorder.test.ts`, `tests/demo.test.ts` | a recorded directory feeds the lens; the demo prints five sections and is stable across runs |
| The lens works when market pairs are refused | `src/analyzer.ts`, `src/data-source.ts`, `src/service.ts` | `tests/analyzer.test.ts`, `tests/service.test.ts`, `tests/demo.test.ts` | a 403 from market pairs yields the token basis with the reason on the lens and in receipts; network errors still throw |
| Tokens in another unit do not fake a spread | `src/analyzer.ts`, `src/receipts.ts` | `tests/analyzer.test.ts`, `tests/service.test.ts` | prices more than 2x from the highest-volume quote are excluded, named and flagged `mixed-denominations` |
| Tokens without a price are reported, not dropped | `src/normalize.ts`, `src/analyzer.ts`, `src/service.ts` | `tests/normalize.test.ts`, `tests/analyzer.test.ts` | a `null` price keeps the token as a pair without a quote and names it in `unpriced` |
| Synthetic data is never shown as live | `src/demo.ts` | `tests/demo.test.ts` | the demo says SYNTHETIC and no API call for the synthetic manifest |
| An agent can call the analysis | `src/mcp/server.ts` | `tests/mcp.test.ts` | `tools/list` and `tools/call` over JSON-RPC |
| The transport behaves as JSON-RPC 2.0 | `src/mcp/stdio.ts` | `tests/mcp.test.ts` | unknown method error code, notifications unanswered, invalid request rejected |
| The CLI exposes the workflow | `src/cli.ts` | `tests/demo.test.ts` for demo directory selection; manual runs recorded in `AUDIT.md` | `list`, `lens`, `compare`, `receipts`, `explain`, `record`, `demo`, `integrity` |
| Per-token integrity: a priced token can quietly leave the level its peers agree on | `src/token-integrity.ts`, `src/normalize.ts` (`normalizeOhlcvCandles`), `src/cmc-client.ts` (`getOhlcvHistorical`) | `tests/token-integrity.test.ts` | peer-median deviation per day, weekday/weekend split, `not-enough-history` below the minimum, candle parsing of the documented positional-array shape |
| The integrity metric is wired to the service and has its own receipt, kept out of composite risk | `src/service.ts` (`tokenIntegrity`), `src/receipts.ts` (`buildTokenIntegrityReceipt`), `src/ohlcv-source.ts` | `tests/service.test.ts` (`RwaLensService.tokenIntegrity`) | one receipt per asset citing `/v5/cryptocurrency/ohlcv/historical`; the per-gram silver wrapper is flagged against its peers while the three per-ounce wrappers are not; `AssetLens.riskScore` is unchanged by this metric |
