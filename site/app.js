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
    } else if (key === 'html') {
      node.innerHTML = value;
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

function riskTier(score, allScores) {
  const max = Math.max(...allScores, 1);
  const ratio = score / max;
  if (ratio > 0.8) {
    return 'high';
  }
  if (ratio > 0.45) {
    return 'mid';
  }
  return 'low';
}

function renderRiskGrid(data) {
  const grid = document.querySelector('#risk-grid');
  grid.innerHTML = '';
  const scores = data.assets.map((asset) => asset.riskScore);
  data.assets.forEach((asset, index) => {
    const tier = riskTier(asset.riskScore, scores);
    const flags = asset.flags.length > 0
      ? asset.flags.map((flag) => el('span', { class: 'flag', text: flag }))
      : [el('span', { class: 'flag none', text: 'no flags' })];
    const basisLabel = asset.basis === 'market_pairs'
      ? 'market pairs'
      : `tokenized versions${asset.marketPairsUnavailable ? ' (pairs unavailable)' : ''}`;
    const tokensLabel = `${asset.tokensCompared} compared`
      + (asset.excluded > 0 ? `, ${asset.excluded} excluded` : '')
      + (asset.unpriced.length > 0 ? `, ${asset.unpriced.length} unpriced` : '');

    const bar = el('div', { class: `risk-bar risk-${tier}` }, [
      el('span', { style: `width:${Math.min(100, (asset.riskScore / Math.max(...scores, 1)) * 100).toFixed(0)}%` }),
    ]);

    const dl = el('dl', {}, [
      el('dt', { text: 'Basis' }), el('dd', { text: basisLabel }),
      el('dt', { text: 'Tokens' }), el('dd', { text: tokensLabel }),
      el('dt', { text: 'Spread' }), el('dd', { text: pct(asset.spreadPct) }),
      el('dt', { text: 'Top share' }), el('dd', { text: pct(asset.topSharePct) }),
      el('dt', { text: 'Max drawdown' }), el('dd', { text: pct(asset.maxDrawdownPct) }),
      el('dt', { text: 'Annualized vol.' }), el('dd', { text: pct(asset.annualizedVolatilityPct) }),
    ]);

    const card = el('div', { class: 'risk-card fade-in', style: `animation-delay:${index * 60}ms` }, [
      el('span', { class: 'rank', text: `#${index + 1}` }),
      el('p', { class: 'name', text: `${asset.symbol}` }),
      el('p', { class: 'sub', text: asset.name }),
      el('div', { class: 'score-row' }, [
        el('span', { class: 'score', text: asset.riskScore.toFixed(2) }),
        el('span', { class: 'score-max', text: '/ 100 risk' }),
      ]),
      bar,
      dl,
      el('div', { class: 'flags' }, flags),
    ]);
    grid.appendChild(card);
  });
}

function renderReceiptChain(data) {
  document.querySelector('#receipt-asset').textContent = `for ${data.focus.symbol}`;
  document.querySelector('#receipt-asset').className = 'badge live';
  const list = document.querySelector('#receipt-list');
  list.innerHTML = '';
  for (const receipt of data.focus.receipts) {
    const wrap = el('div', { class: 'receipt' });
    wrap.appendChild(el('h3', { html: `${receipt.metric} = <span class="val">${receipt.result ?? 'n/a'}</span> ${receipt.units}` }));
    wrap.appendChild(el('p', { class: 'mono muted small', text: `source  ${receipt.endpoint} ${JSON.stringify(receipt.request)} at ${receipt.fetchedAt}` }));
    wrap.appendChild(el('p', { class: 'mono muted small', text: `formula ${receipt.formula}` }));
    const pre = el('pre', {}, [el('code', { text: JSON.stringify(receipt.inputs, null, 2) })]);
    wrap.appendChild(pre);
    list.appendChild(wrap);
  }
  document.querySelector('#reproduce-cmd').textContent =
    `receipt hash: sha256 ${data.focus.receiptHash}\nreproduce: npm run rwa -- receipts --asset ${data.focus.assetId} --fixture fixtures/live --now ${data.recordedAt}`;
}

function renderEndpoints(data) {
  const tbody = document.querySelector('#endpoint-rows');
  tbody.innerHTML = '';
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

function setBadge(text, variant) {
  const badge = document.querySelector('#run-badge');
  badge.className = `badge ${variant}`;
  badge.textContent = text;
}

async function main() {
  const { viaFunction, data } = await loadViewModel();
  const endpointsResponse = await fetch('data.json');
  const endpointsData = await endpointsResponse.json();

  if (data.kind === 'live-call') {
    setBadge('LIVE CALL · via /api/lens just now', 'live');
  } else if (data.kind === 'live-recording') {
    setBadge(`LIVE RECORDING · ${data.recordedAt}`, 'live');
  } else {
    setBadge('SYNTHETIC · no API call was made', '');
  }
  document.querySelector('#run-caption').textContent = viaFunction
    ? `Served by /api/lens just now (${data.note ?? 'live or recorded-snapshot'}). Falls back to the static recorded snapshot below if that function is unreachable.`
    : `/api/lens was unreachable (not deployed, or this page was opened as a static file), so this is the pre-recorded snapshot from fixtures/live, captured ${data.recordedAt}.`;

  const assetsChip = document.querySelector('#stat-row .stat-chip:first-child .n');
  if (assetsChip) {
    assetsChip.textContent = String(data.assets.length);
  }

  renderRiskGrid(data);
  renderReceiptChain(data);
  renderEndpoints(endpointsData);

  document.querySelector('#generated-at').textContent = viaFunction
    ? `Risk cards and receipt above came from /api/lens at ${data.generatedAt}; the endpoint log below is still the recorded capture that seeded this page's fallback data.`
    : `Page data generated ${data.generatedAt} from fixtures/live, recorded ${data.recordedAt}.`;
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  setBadge('COULD NOT LOAD', 'error');
  document.querySelector('#run-caption').textContent = `Could not load the lens data: ${message}`;
});

setTimeout(() => {
  const section = document.querySelector('#x-post');
  const embedded = section?.querySelector('iframe') !== null;
  if (!embedded) {
    const fallback = document.querySelector('#x-post-fallback');
    const blockquote = document.querySelector('#x-post blockquote.twitter-tweet');
    if (fallback) {
      fallback.style.display = 'block';
    }
    if (blockquote) {
      blockquote.style.display = 'none';
    }
  }
}, 4000);
