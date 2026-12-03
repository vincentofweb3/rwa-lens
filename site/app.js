function pct(value) {
  return `${(value * 100).toFixed(2)}%`;
}

function el(tag, attrs, children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (key === 'class') {
      node.className = value;
    } else if (key === 'text') {
      node.textContent = value;
    } else {
      node.setAttribute(key, value);
    }
  }
  for (const child of children ?? []) {
    node.appendChild(child);
  }
  return node;
}

function cell(label, text, className) {
  return el('td', { 'data-label': label, class: className ?? '', text });
}

function renderRiskTable(data) {
  const tbody = document.querySelector('#risk-table tbody');
  data.assets.forEach((asset, index) => {
    const flags = asset.flags.length > 0
      ? asset.flags.map((flag) => el('span', { class: 'flag', text: flag }))
      : [el('span', { class: 'flag none', text: 'none' })];
    const basisLabel = asset.basis === 'market_pairs'
      ? 'market pairs'
      : `tokenized versions${asset.marketPairsUnavailable ? ' (market pairs unavailable)' : ''}`;
    const tokensLabel = `${asset.tokensCompared} compared`
      + (asset.excluded > 0 ? `, ${asset.excluded} excluded` : '')
      + (asset.unpriced.length > 0 ? `, ${asset.unpriced.length} without a price` : '');
    const row = el('tr', {}, [
      cell('Rank', String(index + 1)),
      cell('Asset', `${asset.symbol} (${asset.name})`),
      cell('Risk', asset.riskScore.toFixed(2)),
      cell('Basis', basisLabel),
      cell('Tokens compared', tokensLabel),
      cell('Spread', pct(asset.spreadPct)),
      cell('Top share', pct(asset.topSharePct)),
      cell('Max drawdown', pct(asset.maxDrawdownPct)),
    ]);
    const flagCell = el('td', { 'data-label': 'Flags' }, flags);
    row.appendChild(flagCell);
    tbody.appendChild(row);
  });
}

function renderReceiptChain(data) {
  document.querySelector('#receipt-asset').textContent = `for ${data.focus.symbol}`;
  const list = document.querySelector('#receipt-list');
  for (const receipt of data.focus.receipts) {
    const wrap = el('div', { class: 'receipt' });
    wrap.appendChild(el('h3', { text: `${receipt.metric} = ${receipt.result ?? 'n/a'} ${receipt.units}` }));
    wrap.appendChild(el('p', { class: 'mono muted', text: `source  ${receipt.endpoint} ${JSON.stringify(receipt.request)} at ${receipt.fetchedAt}` }));
    wrap.appendChild(el('p', { class: 'mono muted', text: `formula ${receipt.formula}` }));
    const pre = el('pre', { text: JSON.stringify(receipt.inputs, null, 2) });
    wrap.appendChild(pre);
    list.appendChild(wrap);
  }
  document.querySelector('#reproduce-cmd').textContent =
    `receipt hash: sha256 ${data.focus.receiptHash}\nreproduce: npm run rwa -- receipts --asset ${data.focus.assetId} --fixture fixtures/live --now ${data.recordedAt}`;
}

function renderEndpoints(data) {
  const tbody = document.querySelector('#endpoint-rows');
  for (const entry of data.manifest) {
    const statusText = entry.ok ? `OK ${entry.httpStatus}` : `FAIL ${entry.httpStatus ?? ''}`;
    const statusCell = cell('Status', statusText, entry.ok ? 'status-ok' : 'status-fail');
    const errorSuffix = entry.ok ? '' : ` (error_code ${entry.errorCode ?? 'unknown'}: ${entry.errorMessage ?? ''})`;
    const row = el('tr', {}, [
      statusCell,
      cell('Endpoint', entry.endpoint),
      cell('Request URL', `${entry.requestUrl}${errorSuffix}`, 'mono'),
      cell('Credits', entry.creditCount === null ? 'n/a' : String(entry.creditCount)),
    ]);
    tbody.appendChild(row);
  }
}

function summarizeBundle(bundle) {
  const lens = bundle.lens;
  return {
    assetId: lens.assetId,
    symbol: lens.symbol,
    name: lens.assetName,
    type: lens.type,
    riskScore: lens.riskScore,
    basis: lens.basis,
    marketPairsUnavailable: lens.marketPairsUnavailable,
    tokensCompared: lens.dispersion.pairs,
    excluded: lens.dispersion.excluded.length,
    unpriced: lens.unpriced,
    spreadPct: lens.dispersion.spreadPct,
    hhi: lens.concentration.hhi,
    topSharePct: lens.concentration.topShare,
    ageSeconds: lens.freshness.ageSeconds,
    stale: lens.freshness.stale,
    annualizedVolatilityPct: lens.volatility.annualizedPct,
    maxDrawdownPct: lens.volatility.maxDrawdownPct,
    flags: lens.flags,
    receiptHash: bundle.receiptHash,
  };
}

function viewModelFromLiveResponse(liveBody) {
  const ranked = [...liveBody.bundles].sort((a, b) => b.lens.riskScore - a.lens.riskScore);
  const focusBundle = ranked[0];
  return {
    kind: liveBody.source === 'live' ? 'live-call' : 'live-recording',
    baseUrl: 'https://pro-api.coinmarketcap.com',
    recordedAt: liveBody.generatedAt,
    generatedAt: liveBody.generatedAt,
    assets: ranked.map(summarizeBundle),
    focus: {
      assetId: focusBundle.lens.assetId,
      symbol: focusBundle.lens.symbol,
      receiptHash: focusBundle.receiptHash,
      receipts: focusBundle.receipts,
    },
    note: liveBody.note,
  };
}

async function loadViewModel() {
  try {
    const liveResponse = await fetch('/api/lens', { headers: { accept: 'application/json' } });
    if (liveResponse.ok) {
      const liveBody = await liveResponse.json();
      if (Array.isArray(liveBody.bundles) && liveBody.bundles.length > 0) {
        return { viaFunction: true, data: viewModelFromLiveResponse(liveBody) };
      }
    }
  } catch {
    // /api/lens is unreachable (static hosting, not yet deployed, or a network error):
    // fall through to the recorded snapshot below, which is the documented fallback.
  }
  const staticResponse = await fetch('data.json');
  return { viaFunction: false, data: await staticResponse.json() };
}

async function main() {
  const { viaFunction, data } = await loadViewModel();
  const endpointsResponse = await fetch('data.json');
  const endpointsData = await endpointsResponse.json();

  const runBadge = document.querySelector('#run-badge');
  if (data.kind === 'live-call') {
    runBadge.textContent = `LIVE CALL · via /api/lens just now`;
    runBadge.className = 'badge live';
  } else if (data.kind === 'live-recording') {
    runBadge.textContent = `LIVE RECORDING · ${data.recordedAt}`;
    runBadge.className = 'badge live';
  } else {
    runBadge.textContent = 'SYNTHETIC · no API call was made';
    runBadge.className = 'badge';
  }
  document.querySelector('#run-caption').textContent = viaFunction
    ? `Served by /api/lens just now (${data.note ?? 'live or recorded-snapshot'}). Falls back to the static recorded snapshot below if that function is unreachable.`
    : `/api/lens was unreachable (not deployed, or this page was opened as a static file), so this is the pre-recorded snapshot from fixtures/live, captured ${data.recordedAt}.`;

  renderRiskTable(data);
  renderReceiptChain(data);
  renderEndpoints(endpointsData);

  document.querySelector('#generated-at').textContent = viaFunction
    ? `Risk table and receipt above came from /api/lens at ${data.generatedAt}; the endpoint log below is still the recorded capture that seeded this page's fallback data.`
    : `Page data generated ${data.generatedAt} from fixtures/live, recorded ${data.recordedAt}.`;
}

main().catch((error) => {
  document.querySelector('#run-caption').textContent =
    `Could not load the lens data: ${error instanceof Error ? error.message : String(error)}`;
});
