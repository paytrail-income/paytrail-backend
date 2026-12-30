# Paytrail backend

The API behind Paytrail: income statements for people who get paid on Stellar.

If you are paid in USDC or XLM and a bank, a tax office or a visa application asks
what you earned, a block explorer is not an answer. Paytrail takes a public address
and returns every payment in and out, labelled, with its value on the day.

A statement is a record of payments. **It is not tax advice.**

**Live demo:** https://paytrail-income-app.onrender.com. It runs on a free plan, so the first
statement after a quiet spell can take about a minute.

The other parts: the [web app](https://github.com/paytrail-income/paytrail-app) and the
[receipts contract](https://github.com/paytrail-income/paytrail-contracts).

## Run it

You need Node 22 or newer. No keys, accounts or paid services are required.

```sh
npm ci
npm run dev
```

```sh
curl -X POST http://localhost:8787/statement -d '{"address":"G..."}'
```

Settings are listed in [.env.example](.env.example). To put it online for free, see
[DEPLOY.md](DEPLOY.md).

## API

`GET /health` returns `{"ok":true}`.

`POST /statement` takes JSON:

| Field | Required | Meaning |
|---|---|---|
| `address` | yes | Public address, starting with `G`. Secret keys are refused. |
| `currency` | no | `usd` (default), `gbp` or `cad` |
| `from`, `to` | no | Days as `YYYY-MM-DD`, UTC, within the last 12 months |
| `ownAddresses` | no | Your other addresses, so moves between them are not counted as income |

It returns `entries`, `totals` and `warnings`. **Show the warnings**: they say when a
statement is incomplete or prices could not be loaded.

Each entry has a `label` (`income`, `transfer`, `swap`, `fee` or `other`), a
`labelReason`, a `price` and `value` (both `null` when there is no price), and a
`receipt` when the payer confirmed the reason through the receipts contract.

## How it works

1. Reads the account's operations and effects from Horizon. Effects are what changed
   the balance, so payments, path payments, Soroban transfers, claimable balances,
   trades, liquidity pools and account merges all appear.
2. Adds one row per network fee the account paid.
3. Labels each row with simple rules. Users can change any label in the app.
4. Prices each row with CoinGecko's daily price (the first of that UTC day).

Nothing is stored. Requests and addresses are not logged.

## Checking the data

```sh
npm run prove -- G...
```

prints 12 months of rows. For an account created inside that window it also checks
that the rows add up to today's balance of every asset.

## Limits

- **History:** 12 months. Public Horizon keeps about 13.
- **Busy accounts:** reading stops after 10,000 records and the statement says it is
  incomplete.
- **Prices:** XLM, USDC, EURC and AQUA, matched by issuer. Everything else shows no
  price. The free CoinGecko plan covers 365 days and has a low rate limit. Its terms
  do not allow keeping an archive, so prices are cached in memory for 12 hours.
- **Receipts:** only direct calls to the receipts contract are recognised. A receipt
  shows which address signed the payment, not who that person is.

## Not done yet

- Currencies NGN, KES, GHS, INR, BRL and EUR. CoinGecko has no KES or GHS price, so
  those two need an exchange rate source.
- Better labels for claimable balances, liquidity pools and account merges.
- Custom contract tokens, full history, accounts and QuickBooks export.

## Data and credits

Price data by [CoinGecko](https://www.coingecko.com/en/api). Payment history from
the Stellar Development Foundation's public Horizon server.

## License

[MIT](LICENSE)
