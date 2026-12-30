# Deploying the free demo

[`render.yaml`](render.yaml) sets up both halves on [Render](https://render.com):

| Service | Address | What it is |
|---|---|---|
| `paytrail-income-app` | https://paytrail-income-app.onrender.com | The web app, built from `tap-frontend` |
| `paytrail-income-api` | https://paytrail-income-api.onrender.com | This API |

Nothing here needs a paid plan.

## Steps

1. Get a free "Demo" API key from [CoinGecko](https://www.coingecko.com/en/api). The API
   runs without one, but prices will often fail on a shared server.
2. Sign up at [Render](https://dashboard.render.com/register) with the GitHub account that
   can see both repositories.
3. Open the Blueprint:

   [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/tapped-twice/tap-backend)

4. When asked for `COINGECKO_API_KEY`, paste the key. Then apply the Blueprint.
5. Open the app, paste a public address and make a statement.

Later pushes deploy by themselves once the tests pass.

## If Render gives a different address

If a name is already taken, Render adds letters to the address. Then set `VITE_API_URL`
on the app and `ALLOWED_ORIGIN` on the API to the real addresses, and redeploy both.

## Limits of the free plan

- The API sleeps after 15 minutes without visitors and takes about a minute to wake.
  The web app wakes it when the page opens and says so if a request is slow.
- A workspace gets 750 free hours a month and a limited amount of traffic. See Render's
  [free plan page](https://render.com/docs/free).

## Check after the first deploy

The API allows 10 statements a minute for each visitor. It tells visitors apart by the
`cf-connecting-ip` header, which has not been checked on a live deploy. Make more than 10
requests in a minute from one connection: the extra ones should get "Too many requests",
while a second connection (a phone on mobile data) still works.

## After renaming the repositories

Update `repo:` in `render.yaml` and the button link above.
