import { horizonSource } from '../core/horizon.js';
import { coinGeckoSource } from '../core/prices.js';
import { createApp } from './app.js';

const env = process.env;
const port = Number(env.PORT ?? 8787);

createApp({
  history: horizonSource({ url: env.HORIZON_URL || undefined }),
  prices: coinGeckoSource({ apiKey: env.COINGECKO_API_KEY || undefined }),
  receiptsContractId: env.RECEIPTS_CONTRACT_ID || undefined,
  allowedOrigin: env.ALLOWED_ORIGIN || undefined,
  clientIpHeader: env.CLIENT_IP_HEADER || undefined,
}).listen(port, () => console.log(`Paytrail API listening on port ${port}`));
