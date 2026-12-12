import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCoinGecko } from '../src/coingecko.mjs';
import { createSolana, WRAPPED_SOL } from '../src/solana.mjs';
import { createApp } from '../server.mjs';

const fixture = async (name) => JSON.parse(await readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const ok = (body) => ({ ok: true, status: 200, json: async () => body });

const OWNER = 'Keeper1111111111111111111111111111111111111';
const THIN = 'ThinToken1111111111111111111111111111111111';
const DEAD = 'NoPooL11111111111111111111111111111111111111';
const UNKNOWN = 'Unknown111111111111111111111111111111111111';
const NFT = 'Nft1111111111111111111111111111111111111111';

const acct = (mint, uiAmount, decimals = 6) => ({ account: { data: { parsed: { info: { mint, tokenAmount: { uiAmount, decimals } } } } } });

async function deps() {
  const multi = await fixture('tokens-multi.json');
  const pools = await fixture('pools.json');
  const cgCalls = [];
  const cgFetch = async (url, init) => {
    cgCalls.push({ url, headers: init.headers });
    return ok(url.includes('/pools') ? pools : multi);
  };
  const rpcFetch = async (_url, init) => {
    const { method, params } = JSON.parse(init.body);
    if (method === 'getBalance') return ok({ result: { value: 2_000_000_000 } });
    if (method === 'getTokenAccountsByOwner') {
      const legacy = params[1].programId.startsWith('Tokenkeg');
      return ok({ result: { value: legacy
        ? [acct(THIN, 1000), acct(THIN, 1000), acct(DEAD, 50), acct(NFT, 1, 0), acct(UNKNOWN, 10)]
        : [acct(THIN, 2000), acct(DEAD, 0)] } });
    }
    return ok({ error: { message: 'unexpected method' } });
  };
  return {
    cgCalls,
    coingecko: createCoinGecko({ apiKey: 'test-key', plan: 'demo', fetchImpl: cgFetch }),
    solana: createSolana({ rpcUrl: 'http://rpc.invalid', fetchImpl: rpcFetch }),
  };
}

async function withServer(d, fn) {
  const app = createApp(d);
  await new Promise((r) => app.listen(0, r));
  try { return await fn(`http://127.0.0.1:${app.address().port}`); } finally { app.close(); }
}

test('wallet report merges accounts, prices them and marks to exit', async () => {
  const d = await deps();
  await withServer(d, async (base) => {
    const res = await fetch(`${base}/api/wallet/${OWNER}`);
    assert.equal(res.status, 200);
    const r = await res.json();
    const bySym = Object.fromEntries(r.positions.map((p) => [p.symbol, p]));
    assert.deepEqual(r.positions.map((p) => p.symbol), ['THIN', 'SOL', 'DEAD']);

    assert.equal(bySym.SOL.mint, WRAPPED_SOL);
    assert.equal(bySym.SOL.native, true);
    assert.equal(bySym.SOL.valueUsd, 200);
    assert.equal(bySym.SOL.grade, 'liquid');

    assert.equal(bySym.THIN.amount, 4000); // three accounts across both token programs
    assert.equal(bySym.THIN.valueUsd, 2000);
    assert.ok(Math.abs(bySym.THIN.impact - 2000 / 22000) < 1e-9);
    assert.equal(bySym.THIN.grade, 'thin');
    assert.ok(Math.abs(bySym.THIN.daysToExit - 5) < 1e-9);

    assert.equal(bySym.DEAD.grade, 'no-pool');
    assert.equal(bySym.DEAD.exitValueUsd, null);

    assert.equal(r.assumptions.participation, 0.1); // the default applies when the query omits it
    assert.equal(r.counts.unpriced, 1); // UNKNOWN has no market data; the NFT is not counted at all
    assert.equal(r.totals.markToMarketUsd, 2300);
    const expectedExit = 200 * (1 - 200 / 500000200) + 2000 * (1 - 2000 / 22000);
    assert.ok(Math.abs(r.totals.markToExitUsd - expectedExit) < 1e-6);

    assert.equal(d.cgCalls[0].headers['x-cg-demo-api-key'], 'test-key');
    assert.ok(d.cgCalls[0].url.startsWith('https://api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/'));
  });
});

test('token report sizes a trade and lists live pools only', async () => {
  const d = await deps();
  await withServer(d, async (base) => {
    const t = await (await fetch(`${base}/api/token/${THIN}?size=500`)).json();
    assert.equal(t.found, true);
    assert.ok(Math.abs(t.impact - 500 / 20500) < 1e-9);
    assert.equal(t.pools.length, 1);
    assert.equal(t.pools[0].dex, 'Raydium');
    assert.equal(t.pools[0].sideDepthUsd, 15000);
  });
});

test('bad input and upstream failures are reported, not thrown', async () => {
  const d = await deps();
  await withServer(d, async (base) => {
    assert.equal((await fetch(`${base}/api/wallet/not-an-address`)).status, 400);
    assert.equal((await fetch(`${base}/api/nope`)).status, 404);
    assert.equal((await fetch(`${base}/../package.json`)).status, 404);
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Data by CoinGecko API/);
  });
  const failing = {
    coingecko: createCoinGecko({ apiKey: 'k', plan: 'pro', fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }) }),
    solana: d.solana,
  };
  await withServer(failing, async (base) => {
    const res = await fetch(`${base}/api/wallet/${OWNER}`);
    assert.equal(res.status, 502);
    assert.match((await res.json()).error, /COINGECKO_API_KEY/);
  });
});
