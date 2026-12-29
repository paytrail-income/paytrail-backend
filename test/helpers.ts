import { createHash } from 'node:crypto';
import { Address, nativeToScVal, StrKey, xdr } from '@stellar/stellar-sdk';
import type { HorizonEffect, HorizonOperation, Movement } from '../src/core/types.js';

const digest = (name: string) => createHash('sha256').update(name).digest();
export const account = (name: string) => StrKey.encodeEd25519PublicKey(digest(name));
export const contract = (name: string) => StrKey.encodeContract(digest(name));

export const ME = account('me');
export const PAYER = account('payer');
export const USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
export const USDC = { code: 'USDC', issuer: USDC_ISSUER };

export function movement(overrides: Partial<Movement> = {}): Movement {
  return {
    id: '1-0',
    date: '2026-12-01T10:00:00Z',
    operationId: '1',
    txHash: 'aa',
    operationType: 'payment',
    direction: 'in',
    asset: USDC,
    amount: '100.0000000',
    counterparty: PAYER,
    memo: null,
    isFee: false,
    receipt: null,
    ...overrides,
  };
}

export function operation(overrides: Partial<HorizonOperation> = {}): HorizonOperation {
  return {
    id: '1',
    type: 'payment',
    source_account: PAYER,
    transaction_hash: 'aa',
    transaction_successful: true,
    created_at: '2026-12-01T10:00:00Z',
    transaction: { fee_account: PAYER, fee_charged: '100' },
    from: PAYER,
    to: ME,
    ...overrides,
  };
}

export function credit(overrides: Partial<HorizonEffect> = {}): HorizonEffect {
  return {
    id: '1-1',
    paging_token: '1-1',
    type: 'account_credited',
    account: ME,
    created_at: '2026-12-01T10:00:00Z',
    asset_type: 'credit_alphanum4',
    asset_code: 'USDC',
    asset_issuer: USDC_ISSUER,
    amount: '100.0000000',
    ...overrides,
  };
}

/** The arguments Horizon reports for a `pay` call on the receipts contract. */
export function payParameters(contractId: string, from: string, to: string, reason: string) {
  const values: xdr.ScVal[] = [
    Address.fromString(contractId).toScVal(),
    xdr.ScVal.scvSymbol('pay'),
    Address.fromString(from).toScVal(),
    Address.fromString(to).toScVal(),
    Address.fromString(contract('token')).toScVal(),
    nativeToScVal(1_000_000_000n, { type: 'i128' }),
    nativeToScVal(reason, { type: 'string' }),
  ];
  return values.map((v) => ({ value: v.toXDR('base64'), type: '' }));
}
