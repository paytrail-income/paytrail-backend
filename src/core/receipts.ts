import { scValToNative, xdr } from '@stellar/stellar-sdk';
import { Address } from '@stellar/stellar-sdk';
import type { HorizonOperation, Receipt } from './types.js';

/**
 * Reads a payment receipt from a call to the receipts contract:
 * `pay(from, to, token, amount, reason)`.
 *
 * Horizon keeps the call's arguments, so nothing has to be recorded as it happens.
 * Parameters are: contract, function name, then the arguments above.
 * Only direct calls are recognised; a call made through another contract is not.
 */
export function readReceipt(
  operation: HorizonOperation,
  contractId: string | undefined,
): Receipt | null {
  if (!contractId || operation.type !== 'invoke_host_function') return null;
  if (!operation.transaction_successful) return null;
  const params = operation.parameters;
  if (!params || params.length !== 7) return null;
  try {
    const values = params.map((p) => xdr.ScVal.fromXDR(p.value, 'base64'));
    const contract = Address.fromScVal(values[0]!).toString();
    if (contract !== contractId || scValToNative(values[1]!) !== 'pay') return null;
    return {
      from: Address.fromScVal(values[2]!).toString(),
      to: Address.fromScVal(values[3]!).toString(),
      reason: String(scValToNative(values[6]!)),
    };
  } catch {
    return null;
  }
}
