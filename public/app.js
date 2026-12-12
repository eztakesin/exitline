// All token names and symbols come from third parties, so they are only ever
// written with textContent, never as HTML.
const $ = (id) => document.getElementById(id);
const usd = (n) => n === null || n === undefined ? 'n/a'
  : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n >= 100 ? 0 : 2 });
const pct = (f) => f === null || f === undefined ? 'n/a' : `${(f * 100).toFixed(f < 0.1 ? 2 : 1)}%`;
const days = (d) => d === null || d === undefined ? 'n/a' : d < 0.05 ? 'under an hour' : d < 1 ? `${Math.ceil(d * 24)} h` : `${d.toFixed(1)} d`;
const GRADES = { liquid: 'Liquid', tight: 'Tight', thin: 'Thin', trapped: 'Trapped', 'no-pool': 'No pool' };
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

let selectedMint = null;

function status(text, isError = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', isError);
}

async function getJson(path) {
  const res = await fetch(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed with ${res.status}.`);
  return body;
}

function cell(text, cls) {
  const td = document.createElement('td');
  td.textContent = text;
  if (cls) td.className = cls;
  return td;
}

function renderWallet(r) {
  $('mtm').textContent = usd(r.totals.markToMarketUsd);
  $('mte').textContent = usd(r.totals.markToExitUsd);
  $('haircut').textContent = `${usd(r.totals.haircutUsd)} (${pct(r.totals.haircutPct)})`;
  const c = r.counts;
  const extra = [
    c.unpriced ? `${c.unpriced} without market data` : '',
    c.dust ? `${c.dust} under the minimum value` : '',
    c.skippedOverLimit ? `${c.skippedOverLimit} not checked (limit reached)` : '',
  ].filter(Boolean).join(', ');
  $('counts').textContent = `${c.positions} positions shown${extra ? `. Left out: ${extra}` : ''}. Assumes you take ${pct(r.assumptions.participation)} of 24h volume.`;

  const rows = $('rows');
  rows.replaceChildren();
  for (const p of r.positions) {
    const tr = document.createElement('tr');
    tr.tabIndex = 0;
    const name = document.createElement('td');
    const sym = document.createElement('span');
    sym.className = 'sym';
    sym.textContent = p.symbol ?? short(p.mint);
    const mint = document.createElement('span');
    mint.className = 'mint';
    mint.textContent = p.native ? 'SOL (native)' : short(p.mint);
    name.append(sym, mint);
    tr.append(name, cell(usd(p.valueUsd), 'n'), cell(usd(p.depthUsd), 'n'), cell(usd(p.vol24Usd), 'n'),
      cell(pct(p.impact), 'n'), cell(usd(p.exitValueUsd), 'n'), cell(days(p.daysToExit), 'n'),
      cell(GRADES[p.grade] ?? p.grade, `grade ${p.grade}`));
    const open = () => openDetail(p.mint, p.symbol ?? short(p.mint), Math.max(1, Math.round(p.valueUsd)));
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    rows.append(tr);
  }
  $('summary').hidden = false;
  $('positions').hidden = false;
}

async function loadWallet(address) {
  status('Reading balances from Solana and market data from CoinGecko…');
  $('summary').hidden = true; $('positions').hidden = true; $('detail').hidden = true;
  try {
    const part = $('participation').value;
    const r = await getJson(`/api/wallet/${encodeURIComponent(address)}?participation=${part}`);
    renderWallet(r);
    status(r.positions.length ? '' : 'No priced token positions found in this wallet.');
  } catch (err) {
    status(err.message, true);
  }
}

function renderToken(t) {
  const dl = $('sizing');
  dl.replaceChildren();
  const add = (k, v) => {
    const d = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    d.append(dt, dd); dl.append(d);
  };
  add('Impact if done at once', pct(t.impact));
  add('Lost to price impact', usd(t.haircutUsd));
  add('Days to work the order', days(t.daysToExit));
  for (const s of t.sizing) add(`Largest clip at ${pct(s.cap)} impact`, `${usd(s.maxUsd)} (${s.clips ?? 'n/a'} clips)`);
  const rows = $('pool-rows');
  rows.replaceChildren();
  for (const p of t.pools) {
    const tr = document.createElement('tr');
    tr.append(cell(p.name ?? short(p.address ?? '')), cell(p.dex ?? ''), cell(usd(p.reserveUsd), 'n'),
      cell(usd(p.vol24Usd), 'n'), cell(pct(p.impactIfAllHere), 'n'), cell(usd(p.maxAt1Pct), 'n'));
    rows.append(tr);
  }
}

async function loadToken() {
  if (!selectedMint) return;
  status('Sizing…');
  try {
    const size = Math.max(1, Number($('size').value) || 1000);
    const t = await getJson(`/api/token/${encodeURIComponent(selectedMint)}?size=${size}&participation=${$('participation').value}`);
    if (!t.found) { status('CoinGecko has no pool data for this token.', true); return; }
    renderToken(t);
    status('');
  } catch (err) {
    status(err.message, true);
  }
}

function openDetail(mint, label, size) {
  selectedMint = mint;
  $('detail-title').textContent = `Size a trade in ${label}`;
  $('size').value = size;
  $('detail').hidden = false;
  loadToken();
  $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('wallet-form').addEventListener('submit', (e) => { e.preventDefault(); loadWallet($('wallet').value.trim()); });
$('size-form').addEventListener('submit', (e) => { e.preventDefault(); loadToken(); });
$('connect').addEventListener('click', async () => {
  const provider = window.phantom?.solana ?? window.solana;
  if (!provider?.connect) { status('No Solana wallet extension found. Paste an address instead.', true); return; }
  try {
    const { publicKey } = await provider.connect();
    $('wallet').value = publicKey.toString();
    loadWallet($('wallet').value);
  } catch {
    status('The wallet connection was cancelled.', true);
  }
});
