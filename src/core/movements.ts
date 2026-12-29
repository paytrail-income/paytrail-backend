import { fromStroops, toStroops } from './amount.js';
import { readReceipt } from './receipts.js';
import type { Asset, HorizonEffect, HorizonOperation, Movement } from './types.js';

export const XLM: Asset = { code: 'XLM', issuer: null };

export function assetKey(asset: Asset): string {
  return asset.issuer ? `${asset.code}:${asset.issuer}` : asset.code;
}

function toAsset(type?: string, code?: string, issuer?: string): Asset {
  if (type === 'native') return XLM;
  return { code: code ?? 'unknown', issuer: issuer ?? null };
}

/** Liquidity pool effects name assets as "native" or "CODE:ISSUER". */
function parseReserveAsset(value: string): Asset {
  if (value === 'native') return XLM;
  const [code, issuer] = value.split(':');
  return { code: code!, issuer: issuer ?? null };
}

interface Change {
  direction: 'in' | 'out';
  asset: Asset;
  amount: string;
}

function changesFrom(
  effect: HorizonEffect,
  operation: HorizonOperation | undefined,
  address: string,
): Change[] {
  switch (effect.type) {
    case 'account_created':
      return [{ direction: 'in', asset: XLM, amount: effect.starting_balance! }];
    case 'account_credited':
    case 'account_debited':
      return [
        {
          direction: effect.type === 'account_credited' ? 'in' : 'out',
          asset: toAsset(effect.asset_type, effect.asset_code, effect.asset_issuer),
          amount: effect.amount!,
        },
      ];
    case 'trade':
      // A path payment already reports what left and arrived as debit and credit.
      // Counting its trades too would count the money twice.
      if (operation?.type.startsWith('path_payment') && operation.source_account === address) {
        return [];
      }
      return [
        {
          direction: 'out',
          asset: toAsset(effect.sold_asset_type, effect.sold_asset_code, effect.sold_asset_issuer),
          amount: effect.sold_amount!,
        },
        {
          direction: 'in',
          asset: toAsset(
            effect.bought_asset_type,
            effect.bought_asset_code,
            effect.bought_asset_issuer,
          ),
          amount: effect.bought_amount!,
        },
      ];
    case 'liquidity_pool_deposited':
      return (effect.reserves_deposited ?? []).map((r) => ({
        direction: 'out',
        asset: parseReserveAsset(r.asset),
        amount: r.amount,
      }));
    case 'liquidity_pool_withdrew':
      return (effect.reserves_received ?? []).map((r) => ({
        direction: 'in',
        asset: parseReserveAsset(r.asset),
        amount: r.amount,
      }));
    default:
      return [];
  }
}

function counterpartyFor(
  operation: HorizonOperation | undefined,
  change: Change,
  address: string,
): string | null {
  if (!operation) return null;
  const incoming = change.direction === 'in';
  switch (operation.type) {
    case 'payment':
    case 'path_payment_strict_send':
    case 'path_payment_strict_receive':
      return (incoming ? operation.from : operation.to) ?? null;
    case 'create_account':
      return (incoming ? operation.funder : operation.account) ?? null;
    case 'account_merge':
      return (incoming ? operation.account : operation.into) ?? null;
    case 'invoke_host_function': {
      const match = operation.asset_balance_changes?.find(
        (c) =>
          (incoming ? c.to : c.from) === address &&
          toStroops(c.amount) === toStroops(change.amount) &&
          (c.asset_code ?? 'XLM') === change.asset.code,
      );
      return (incoming ? match?.from : match?.to) ?? null;
    }
    default:
      return null;
  }
}

/** The operation id is the first part of an effect's paging token. */
function operationIdOf(effect: HorizonEffect): string {
  return effect.paging_token.split('-')[0]!;
}

/** Turns an account's Horizon history into a list of balance changes, newest first. */
export function toMovements(
  address: string,
  operations: HorizonOperation[],
  effects: HorizonEffect[],
  receiptsContractId?: string,
): Movement[] {
  const byId = new Map(operations.map((op) => [op.id, op]));
  const movements: Movement[] = [];

  for (const effect of effects) {
    const operationId = operationIdOf(effect);
    const operation = byId.get(operationId);
    const changes = changesFrom(effect, operation, address);
    changes.forEach((change, index) => {
      if (toStroops(change.amount) === 0n) return;
      const receipt = operation ? readReceipt(operation, receiptsContractId) : null;
      movements.push({
        id: `${effect.paging_token}-${index}`,
        date: effect.created_at,
        operationId,
        // An offer filled by someone else's transaction is not in the account's operations.
        txHash: operation?.transaction_hash ?? '',
        operationType: operation?.type ?? 'offer_filled',
        direction: change.direction,
        asset: change.asset,
        amount: change.amount,
        counterparty: counterpartyFor(operation, change, address),
        memo: operation?.transaction?.memo ?? null,
        isFee: false,
        receipt: receipt && (receipt.to === address || receipt.from === address) ? receipt : null,
      });
    });
  }

  // One fee per transaction, including failed ones: those are charged too.
  const charged = new Set<string>();
  for (const operation of operations) {
    const tx = operation.transaction;
    if (!tx || tx.fee_account !== address || charged.has(operation.transaction_hash)) continue;
    charged.add(operation.transaction_hash);
    const fee = BigInt(tx.fee_charged);
    if (fee === 0n) continue;
    movements.push({
      id: `fee-${operation.transaction_hash}`,
      date: operation.created_at,
      operationId: operation.id,
      txHash: operation.transaction_hash,
      operationType: 'network_fee',
      direction: 'out',
      asset: XLM,
      amount: fromStroops(fee),
      counterparty: null,
      memo: null,
      isFee: true,
      receipt: null,
    });
  }

  return movements.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}
