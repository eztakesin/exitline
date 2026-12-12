// Reads a wallet's balances straight from a Solana RPC node.

export const WRAPPED_SOL = 'So11111111111111111111111111111111111111112';
const TOKEN_PROGRAMS = [
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', // SPL Token
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', // Token-2022
];
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const isAddress = (s) => typeof s === 'string' && BASE58.test(s);

export class RpcError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'RpcError';
    this.status = status;
  }
}

export function createSolana({ rpcUrl, fetchImpl = fetch } = {}) {
  let id = 0;
  async function call(method, params) {
    let res;
    try {
      res = await fetchImpl(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw new RpcError(`Solana RPC request failed: ${err.message}`);
    }
    if (!res.ok) {
      throw new RpcError(`Solana RPC answered ${res.status}.${res.status === 429 ? ' Rate limit reached; set SOLANA_RPC_URL to your own endpoint.' : ''}`,
        res.status === 429 ? 429 : 502);
    }
    const body = await res.json();
    if (body.error) throw new RpcError(`Solana RPC error: ${body.error.message ?? 'unknown'}`);
    return body.result;
  }

  /** @returns {Promise<{mint:string, amount:number, decimals:number, native?:boolean}[]>} */
  async function holdings(owner) {
    const [lamports, ...accountSets] = await Promise.all([
      call('getBalance', [owner]),
      ...TOKEN_PROGRAMS.map((programId) =>
        call('getTokenAccountsByOwner', [owner, { programId }, { encoding: 'jsonParsed' }])),
    ]);
    const byMint = new Map();
    for (const set of accountSets) {
      for (const acc of set?.value ?? []) {
        const info = acc?.account?.data?.parsed?.info;
        const mint = info?.mint;
        const ui = info?.tokenAmount?.uiAmount;
        const decimals = info?.tokenAmount?.decimals;
        if (!isAddress(mint) || typeof ui !== 'number' || ui <= 0) continue;
        const prev = byMint.get(mint);
        byMint.set(mint, { mint, amount: (prev?.amount ?? 0) + ui, decimals });
      }
    }
    const sol = (lamports?.value ?? 0) / 1e9;
    if (sol > 0) {
      const prev = byMint.get(WRAPPED_SOL);
      byMint.set(WRAPPED_SOL, { mint: WRAPPED_SOL, amount: (prev?.amount ?? 0) + sol, decimals: 9, native: true });
    }
    return [...byMint.values()];
  }

  return { holdings };
}
