// Thin client for the CoinGecko onchain API (network: solana).

const BASES = {
  pro: { url: 'https://pro-api.coingecko.com/api/v3', header: 'x-cg-pro-api-key', batch: 50 },
  demo: { url: 'https://api.coingecko.com/api/v3', header: 'x-cg-demo-api-key', batch: 30 },
};

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export class CoinGeckoError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'CoinGeckoError';
    this.status = status;
  }
}

export function createCoinGecko({ apiKey, plan = 'pro', fetchImpl = fetch, ttlMs = 60_000 } = {}) {
  const base = BASES[plan];
  if (!base) throw new Error(`Unknown COINGECKO_PLAN "${plan}". Use "pro" or "demo".`);
  const cache = new Map();

  async function get(path) {
    const hit = cache.get(path);
    if (hit && hit.expires > Date.now()) return hit.body;
    const headers = { accept: 'application/json' };
    if (apiKey) headers[base.header] = apiKey;
    let res;
    try {
      res = await fetchImpl(base.url + path, { headers, signal: AbortSignal.timeout(15_000) });
    } catch (err) {
      throw new CoinGeckoError(`CoinGecko request failed: ${err.message}`, 502);
    }
    if (!res.ok) {
      const hint = res.status === 401 || res.status === 403 ? ' Check COINGECKO_API_KEY and COINGECKO_PLAN.'
        : res.status === 429 ? ' Rate limit reached.' : '';
      throw new CoinGeckoError(`CoinGecko answered ${res.status}.${hint}`, res.status === 429 ? 429 : 502);
    }
    const body = await res.json();
    cache.set(path, { body, expires: Date.now() + ttlMs });
    return body;
  }

  /** Market data for up to many mints. Returns Map<mint, token>. Unknown mints are simply absent. */
  async function tokens(mints) {
    const out = new Map();
    for (let i = 0; i < mints.length; i += base.batch) {
      const chunk = mints.slice(i, i + base.batch);
      const body = await get(`/onchain/networks/solana/tokens/multi/${chunk.join(',')}`);
      for (const row of body?.data ?? []) {
        const a = row?.attributes;
        if (!a?.address) continue;
        out.set(a.address, {
          mint: a.address,
          name: typeof a.name === 'string' ? a.name : null,
          symbol: typeof a.symbol === 'string' ? a.symbol : null,
          priceUsd: num(a.price_usd),
          fdvUsd: num(a.fdv_usd),
          marketCapUsd: num(a.market_cap_usd),
          // USD value of this token sitting in all of its pools: the token-side depth.
          depthUsd: num(a.total_reserve_in_usd),
          vol24Usd: num(a.volume_usd?.h24),
        });
      }
    }
    return out;
  }

  /** Top pools for one mint, most liquid first. */
  async function pools(mint) {
    const body = await get(`/onchain/networks/solana/tokens/${mint}/pools?include=dex&page=1`);
    const dexNames = new Map();
    for (const inc of body?.included ?? []) {
      if (inc?.type === 'dex') dexNames.set(inc.id, inc.attributes?.name ?? inc.id);
    }
    return (body?.data ?? []).map((row) => {
      const a = row?.attributes ?? {};
      const dexId = row?.relationships?.dex?.data?.id ?? null;
      return {
        address: a.address ?? null,
        name: typeof a.name === 'string' ? a.name : null,
        dex: dexId ? dexNames.get(dexId) ?? dexId : null,
        createdAt: a.pool_created_at ?? null,
        reserveUsd: num(a.reserve_in_usd),
        vol24Usd: num(a.volume_usd?.h24),
        priceChange24: num(a.price_change_percentage?.h24),
      };
    });
  }

  return { tokens, pools, plan };
}
