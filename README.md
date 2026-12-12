# Exitline

**Mark-to-exit for Solana wallets.** A portfolio page tells you what your tokens are worth at the last traded price. Exitline tells you what you would actually receive if you sold them, how long a careful exit would take, and how big each sell order can be before it moves the price.

Built for the Long Tail hackathon (CoinGecko x Superteam Earn), Trading & Financial Markets track.

<!-- Add the live demo link here before submitting -->
Live demo: _add link_

## Why

Long-tail tokens look fine on paper until you try to sell them. A wallet can show $40,000 of a token whose pools hold $15,000 of real depth. Exitline puts three numbers next to every position:

- **Mark-to-exit**: the estimated proceeds after price impact, next to the usual mark-to-market value.
- **Days to exit**: how long it takes to sell the position if you only take a fixed share of daily volume.
- **Sizing sheet**: the largest single sell that stays under 1%, 2% and 5% price impact, and how many orders that makes.

Each position gets a grade: `liquid` (under 1% impact), `tight` (under 5%), `thin` (under 20%), `trapped` (20% or more) or `no pool`.

## Screenshots

<!-- Replace with 2 to 4 real screenshots from a live run -->
| Wallet summary | Position table | Token sizing sheet |
| --- | --- | --- |
| `docs/screenshots/summary.png` | `docs/screenshots/positions.png` | `docs/screenshots/sizing.png` |

## Setup

Requires Node.js 22.9 or newer. There are no npm dependencies to install.

```bash
git clone <this repo>
cd exitline
cp .env.example .env
# put your CoinGecko API key in .env
npm start
```

Open http://localhost:8787, paste a Solana wallet address or press **Connect wallet**.

### Environment variables

| Variable | Meaning |
| --- | --- |
| `COINGECKO_API_KEY` | Your CoinGecko API key. Never commit it. |
| `COINGECKO_PLAN` | `pro` for a paid or hackathon key (pro-api.coingecko.com), `demo` for a free Demo key (api.coingecko.com). |
| `SOLANA_RPC_URL` | Any Solana mainnet JSON-RPC endpoint. Defaults to the public one, which is rate limited. |
| `PORT` | Port for the web server. Defaults to 8787. |

See `.env.example`. The key stays on the server and is never sent to the browser.

### Tests

```bash
npm test
```

The tests run offline against small synthetic fixtures in `test/fixtures`. The app itself never serves fixture data: every number on screen comes from a live CoinGecko or Solana RPC response.

### Docker

```bash
docker build -t exitline .
docker run -p 8787:8787 --env-file .env exitline
```

## How Coingecko API is used

CoinGecko's onchain API is the only source of market data in Exitline. Without it there is nothing to show. Two endpoints are used, both on the `solana` network:

| Endpoint | Used for |
| --- | --- |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | One batched call for every token in the wallet: `price_usd`, `total_reserve_in_usd` (the token's depth across all of its pools), `volume_usd.h24`, `fdv_usd`, `market_cap_usd`, name and symbol. |
| `GET /onchain/networks/solana/tokens/{token_address}/pools?include=dex` | The per-token sizing sheet: each pool's `reserve_in_usd`, 24h volume, 24h price change, creation time and DEX name. |

How the fields turn into results:

- `price_usd` x wallet balance gives the mark-to-market value.
- `total_reserve_in_usd` is the depth the exit model sells into.
- `volume_usd.h24` sets the pace of a careful exit (days to exit).
- Pool `reserve_in_usd` shows where the liquidity actually sits, so a seller can see when one pool holds almost all of it.

Wallet mints are sent in batches (50 per call on a paid plan, 30 on Demo) and responses are cached in memory for 60 seconds, so a wallet with 100 tokens costs two or three calls. The code is in `src/coingecko.mjs`.

Data by CoinGecko API.

## How Solana is used

- The server reads the wallet's holdings straight from a Solana RPC node: `getBalance` for SOL and `getTokenAccountsByOwner` for both the SPL Token program and Token-2022. Balances in several accounts of the same mint are merged. See `src/solana.mjs`.
- The page can connect a Solana wallet (Phantom or any wallet that exposes the same provider) to read its public address. Exitline is read only: it never asks for a signature and never builds a transaction.
- All market data is for the `solana` network, addressed by mint.

## The model, and its limits

Exitline uses a constant-product estimate. For a sell of size `s` into token-side depth `d`:

- price impact = `s / (d + s)`
- largest sell under an impact cap `c` = `c / (1 - c) * d`
- days to exit = `s / (24h volume * participation)`, with participation at 10% by default

These are estimates, not quotes. Known limits:

- Concentrated-liquidity pools and order books do not follow the constant-product curve. Real impact can be lower inside the active range and higher outside it.
- `total_reserve_in_usd` sums every pool. A router may not reach all of them, and aggregated depth overstates what a single order sees.
- Fees, slippage settings, MEV and the price moving while you sell are not modelled.
- Tokens with no price on CoinGecko are counted as "without market data" and left out of the totals, never valued at a guess.
- Only the first 150 tokens of a wallet are checked. The page says how many were not checked.
- Positions worth less than $1 are counted as dust and left out.

Nothing here is financial advice.

## Project layout

```
server.mjs          HTTP server and JSON API
src/model.mjs       exit model (impact, sizing, days to exit, grades)
src/coingecko.mjs   CoinGecko onchain API client
src/solana.mjs      Solana RPC holdings reader
src/report.mjs      wallet and token reports
public/             web page (plain HTML, CSS and JavaScript)
test/               offline tests and synthetic fixtures
```

### API

- `GET /api/wallet/{address}?participation=0.1&minValue=1`
- `GET /api/token/{mint}?size=1000&participation=0.1`
- `GET /api/health`

## Built during the hackathon

All code in this repository was written in December 2026 for the Long Tail hackathon. It is not based on a starter kit.

## License

MIT
