import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCoinGecko } from './src/coingecko.mjs';
import { createSolana, isAddress } from './src/solana.mjs';
import { tokenReport, walletReport } from './src/report.mjs';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

const clamp = (v, lo, hi, dflt) => {
  if (v === null || v === '') return dflt; // absent query parameter
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

export function createApp(deps) {
  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  async function api(url, res) {
    const parts = url.pathname.split('/').filter(Boolean); // ['api', kind, id]
    const participation = clamp(url.searchParams.get('participation'), 0.01, 1, 0.1);
    if (parts[1] === 'health') return json(res, 200, { ok: true, coingeckoPlan: deps.coingecko.plan });
    if (parts[1] === 'wallet' && parts.length === 3) {
      if (!isAddress(parts[2])) return json(res, 400, { error: 'That is not a Solana address.' });
      const minValueUsd = clamp(url.searchParams.get('minValue'), 0, 1e9, 1);
      return json(res, 200, await walletReport(parts[2], deps, { participation, minValueUsd }));
    }
    if (parts[1] === 'token' && parts.length === 3) {
      if (!isAddress(parts[2])) return json(res, 400, { error: 'That is not a Solana token address.' });
      const sizeUsd = clamp(url.searchParams.get('size'), 0, 1e12, 1000);
      return json(res, 200, await tokenReport(parts[2], sizeUsd, deps, { participation }));
    }
    return json(res, 404, { error: 'Unknown endpoint.' });
  }

  async function statics(url, res) {
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = normalize(join(ROOT, rel));
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not found');
    }
  }

  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
      if (url.pathname.startsWith('/api/')) return await api(url, res);
      return await statics(url, res);
    } catch (err) {
      const status = Number.isInteger(err.status) ? err.status : 500;
      if (status === 500) console.error(err);
      json(res, status, { error: status === 500 ? 'Something went wrong on the server.' : err.message });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { COINGECKO_API_KEY, COINGECKO_PLAN = 'pro', SOLANA_RPC_URL = 'https://api.mainnet-beta.solana.com', PORT = '8787' } = process.env;
  if (!COINGECKO_API_KEY) console.warn('COINGECKO_API_KEY is not set. Requests to CoinGecko will likely be refused.');
  const app = createApp({
    coingecko: createCoinGecko({ apiKey: COINGECKO_API_KEY, plan: COINGECKO_PLAN }),
    solana: createSolana({ rpcUrl: SOLANA_RPC_URL }),
  });
  app.listen(Number(PORT), () => console.log(`Exitline is listening on http://localhost:${PORT}`));
}
