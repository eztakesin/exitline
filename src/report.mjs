import { assessPosition, DEFAULTS, impact, maxSizeForCap } from './model.mjs';

export const MAX_TOKENS = 150;

const looksLikeNft = (h) => h.decimals === 0 && h.amount <= 1;

/**
 * Wallet report: mark-to-market against mark-to-exit.
 * @param {string} owner
 * @param {{solana:{holdings:Function}, coingecko:{tokens:Function}}} deps
 */
export async function walletReport(owner, deps, opts = {}) {
  const participation = opts.participation ?? DEFAULTS.participation;
  const minValueUsd = opts.minValueUsd ?? 1;

  const all = (await deps.solana.holdings(owner)).filter((h) => !looksLikeNft(h));
  const considered = all.slice(0, MAX_TOKENS);
  const market = await deps.coingecko.tokens(considered.map((h) => h.mint));

  const positions = [];
  let unpriced = 0;
  let dust = 0;
  for (const h of considered) {
    const m = market.get(h.mint);
    if (!m || m.priceUsd === null) { unpriced += 1; continue; }
    const valueUsd = h.amount * m.priceUsd;
    if (valueUsd < minValueUsd) { dust += 1; continue; }
    positions.push({
      mint: h.mint,
      symbol: m.symbol,
      name: m.name,
      native: Boolean(h.native),
      amount: h.amount,
      priceUsd: m.priceUsd,
      valueUsd,
      depthUsd: m.depthUsd,
      vol24Usd: m.vol24Usd,
      ...assessPosition({ valueUsd, depthUsd: m.depthUsd, vol24Usd: m.vol24Usd, participation }),
    });
  }
  positions.sort((a, b) => b.valueUsd - a.valueUsd);

  const markToMarketUsd = positions.reduce((s, p) => s + p.valueUsd, 0);
  // A position with no pool depth cannot be sold through a pool, so it exits at zero.
  const markToExitUsd = positions.reduce((s, p) => s + (p.exitValueUsd ?? 0), 0);
  const byGrade = {};
  for (const p of positions) byGrade[p.grade] = (byGrade[p.grade] ?? 0) + 1;

  return {
    owner,
    generatedAt: new Date().toISOString(),
    assumptions: { participation, model: 'constant-product, sold at once, token-side depth from CoinGecko total_reserve_in_usd' },
    totals: {
      markToMarketUsd,
      markToExitUsd,
      haircutUsd: markToMarketUsd - markToExitUsd,
      haircutPct: markToMarketUsd > 0 ? (markToMarketUsd - markToExitUsd) / markToMarketUsd : 0,
    },
    counts: { positions: positions.length, unpriced, dust, skippedOverLimit: all.length - considered.length, byGrade },
    positions,
  };
}

/** Sizing sheet for one token and one intended trade size. */
export async function tokenReport(mint, sizeUsd, deps, opts = {}) {
  const participation = opts.participation ?? DEFAULTS.participation;
  const [market, pools] = await Promise.all([deps.coingecko.tokens([mint]), deps.coingecko.pools(mint)]);
  const token = market.get(mint) ?? null;
  if (!token) return { mint, found: false };
  const assessed = assessPosition({ valueUsd: sizeUsd, depthUsd: token.depthUsd, vol24Usd: token.vol24Usd, participation });
  return {
    mint,
    found: true,
    generatedAt: new Date().toISOString(),
    token,
    sizeUsd,
    assumptions: { participation, perPoolDepth: 'half of pool reserve_in_usd' },
    ...assessed,
    pools: pools.filter((p) => p.reserveUsd !== null && p.reserveUsd > 0).map((p) => {
      const side = p.reserveUsd / 2; // balanced-pool approximation of the token side
      return { ...p, sideDepthUsd: side, impactIfAllHere: impact(sizeUsd, side), maxAt1Pct: maxSizeForCap(0.01, side) };
    }),
  };
}
