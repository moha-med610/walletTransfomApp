import { CommissionRulesConfig, TransactionType } from './types';

export const DEFAULT_COMMISSION_RULES: CommissionRulesConfig = {
  withdrawal: {
    belowThresholdAmount: 1000,
    belowThresholdFee: 5,
    stepAmount: 1000,
    stepFee: 10,
  },
  deposit: {
    freeAboveAmount: 500,
    feeAtOrBelow: 5,
  },
  transfer: {
    defaultFlatFee: 0,
  },
};

/**
 * Exact two-decimal rounding (piaster precision) mirroring PostgreSQL NUMERIC(14,2).
 */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Centralized commission calculation engine.
 * Withdrawal:
 *   - < 1,000 EGP => 5 EGP
 *   - >= 1,000 EGP => ceil(amount / 1,000) * 10 EGP
 * Deposit:
 *   - <= 500 EGP => 5 EGP
 *   - > 500 EGP => 0 EGP (Free)
 * Transfer:
 *   - Configurable flat fee (default 0 EGP)
 */
export function calculateCommission(
  transactionType: TransactionType,
  rawAmount: number,
  rules: CommissionRulesConfig = DEFAULT_COMMISSION_RULES
): number {
  const amount = Number.isFinite(rawAmount) ? Math.max(0, rawAmount) : 0;
  if (amount <= 0) return 0;

  if (transactionType === 'withdrawal') {
    if (amount < rules.withdrawal.belowThresholdAmount) {
      return roundMoney(rules.withdrawal.belowThresholdFee);
    }
    const units = Math.ceil(amount / rules.withdrawal.stepAmount);
    return roundMoney(units * rules.withdrawal.stepFee);
  }

  if (transactionType === 'deposit') {
    if (amount > rules.deposit.freeAboveAmount) {
      return 0;
    }
    return roundMoney(rules.deposit.feeAtOrBelow);
  }

  return roundMoney(rules.transfer.defaultFlatFee);
}

/**
 * Computes net / total cash movement summary for the transaction form.
 */
export function computeTransactionSummary(
  transactionType: TransactionType,
  amount: number,
  commission: number
) {
  const safeAmount = roundMoney(Number.isFinite(amount) ? Math.max(0, amount) : 0);
  const safeComm = roundMoney(Number.isFinite(commission) ? Math.max(0, commission) : 0);

  if (transactionType === 'withdrawal') {
    // Customer hands over `amount` from wallet; shop gives customer cash minus commission (or collects commission separately)
    return {
      amount: safeAmount,
      commission: safeComm,
      netAmount: roundMoney(Math.max(0, safeAmount - safeComm)),
      isCashOut: true,
    };
  }

  // Transfer or Deposit: customer pays amount + commission in cash
  return {
    amount: safeAmount,
    commission: safeComm,
    netAmount: roundMoney(safeAmount + safeComm),
    isCashOut: false,
  };
}
