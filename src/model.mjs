// Exit model. Every number here is an estimate derived from pool reserves and
// traded volume. It is not a quote.
//
// Selling `s` USD of a token into a constant-product pool whose token-side
// reserve is worth `d` USD returns s * d / (d + s) USD of the quote asset, so
// the fraction lost to price impact is s / (d + s).

export const DEFAULTS = Object.freeze({
  participation: 0.1, // share of 24h volume we assume can be sold without leading the market
  caps: [0.01, 0.02, 0.05], // price-impact caps used for sizing
});

const isPos = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Fraction of value lost when `sizeUsd` is sold at once into `depthUsd` of token-side reserve. */
export function impact(sizeUsd, depthUsd) {
  if (!isPos(depthUsd)) return null;
  if (!isPos(sizeUsd)) return 0;
  return sizeUsd / (depthUsd + sizeUsd);
}

/** Largest single sale (USD) whose price impact stays at or under `cap`. */
export function maxSizeForCap(cap, depthUsd) {
  if (!isPos(depthUsd) || !(cap > 0 && cap < 1)) return null;
  return (cap / (1 - cap)) * depthUsd;
}

/** Days needed to sell `sizeUsd` when taking `participation` of 24h volume. */
export function daysToExit(sizeUsd, vol24Usd, participation = DEFAULTS.participation) {
  if (!isPos(sizeUsd)) return 0;
  if (!isPos(vol24Usd) || !isPos(participation)) return null;
  return sizeUsd / (vol24Usd * participation);
}

/** Number of separate sales needed to keep each one under `maxClipUsd`. */
export function clips(sizeUsd, maxClipUsd) {
  if (!isPos(sizeUsd)) return 0;
  if (!isPos(maxClipUsd)) return null;
  return Math.ceil(sizeUsd / maxClipUsd);
}

export function grade(impactFraction) {
  if (impactFraction === null) return 'no-pool';
  if (impactFraction < 0.01) return 'liquid';
  if (impactFraction < 0.05) return 'tight';
  if (impactFraction < 0.2) return 'thin';
  return 'trapped';
}

/**
 * @param {{valueUsd:number|null, depthUsd:number|null, vol24Usd:number|null,
 *          participation?:number, caps?:number[]}} p
 */
export function assessPosition(p) {
  const participation = p.participation ?? DEFAULTS.participation;
  const caps = p.caps ?? DEFAULTS.caps;
  const value = isPos(p.valueUsd) ? p.valueUsd : 0;
  const imp = impact(value, p.depthUsd);
  const exitValueUsd = imp === null ? null : value * (1 - imp);
  const sizing = caps.map((cap) => {
    const maxUsd = maxSizeForCap(cap, p.depthUsd);
    return { cap, maxUsd, clips: clips(value, maxUsd) };
  });
  return {
    impact: imp,
    exitValueUsd,
    haircutUsd: imp === null ? null : value - exitValueUsd,
    daysToExit: daysToExit(value, p.vol24Usd, participation),
    grade: grade(imp),
    sizing,
  };
}
