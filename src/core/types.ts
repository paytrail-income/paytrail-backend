/** Shapes read from Horizon. Only the fields Paytrail uses are listed. */
export interface HorizonTransaction {
  fee_account: string;
  fee_charged: string | number;
  memo?: string;
  memo_type?: string;
}

export interface BalanceChange {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  type: string;
  from?: string;
  to?: string;
  amount: string;
}

export interface HorizonOperation {
  id: string;
  type: string;
  source_account: string;
  transaction_hash: string;
  transaction_successful: boolean;
  created_at: string;
  transaction?: HorizonTransaction;
  from?: string;
  to?: string;
  funder?: string;
  account?: string;
  into?: string;
  function?: string;
  parameters?: { value: string; type: string }[];
  asset_balance_changes?: BalanceChange[] | null;
}

export interface ReserveAmount {
  asset: string;
  amount: string;
}

export interface HorizonEffect {
  id: string;
  paging_token: string;
  type: string;
  account: string;
  created_at: string;
  amount?: string;
  starting_balance?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  sold_amount?: string;
  sold_asset_type?: string;
  sold_asset_code?: string;
  sold_asset_issuer?: string;
  bought_amount?: string;
  bought_asset_type?: string;
  bought_asset_code?: string;
  bought_asset_issuer?: string;
  reserves_deposited?: ReserveAmount[];
  reserves_received?: ReserveAmount[];
}

export interface Asset {
  code: string;
  /** null for XLM. */
  issuer: string | null;
}

export type Label = 'income' | 'transfer' | 'swap' | 'fee' | 'other';

export type Currency = 'usd' | 'gbp' | 'cad';

export const CURRENCIES: readonly Currency[] = ['usd', 'gbp', 'cad'];

export interface Receipt {
  reason: string;
  from: string;
  to: string;
}

/** One change to the account's balance. */
export interface Movement {
  id: string;
  date: string;
  operationId: string;
  txHash: string;
  operationType: string;
  direction: 'in' | 'out';
  asset: Asset;
  /** Always positive, 7 decimal places. */
  amount: string;
  counterparty: string | null;
  memo: string | null;
  isFee: boolean;
  receipt: Receipt | null;
}

export interface StatementEntry extends Movement {
  label: Label;
  labelReason: string;
  /** Price of one unit on that day, or null when no price was found. */
  price: number | null;
  value: number | null;
}

export interface Statement {
  address: string;
  currency: Currency;
  from: string;
  to: string;
  generatedAt: string;
  entries: StatementEntry[];
  totals: {
    income: number;
    /** Income rows left out of the total because no price was found. */
    incomeWithoutPrice: number;
  };
  /** Anything that makes the statement less than complete. */
  warnings: string[];
}
