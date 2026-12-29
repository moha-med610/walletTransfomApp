import { roundMoney } from './commission';

export interface ReportVerificationResult {
  valid: boolean;
  issues: string[];
}

export interface ExpectedLedgerBalance {
  accountId: string | null;
  balance: number;
}

export function verifyReportTotals(metrics: {
  commWithdrawal: number;
  commDeposit: number;
  commTransfer: number;
  totalCommissions: number;
  incoming: number;
  outgoing: number;
}): ReportVerificationResult {
  const issues: string[] = [];
  const breakdownTotal = roundMoney(
    metrics.commWithdrawal + metrics.commDeposit + metrics.commTransfer
  );

  if (breakdownTotal !== roundMoney(metrics.totalCommissions)) {
    issues.push(`Commission breakdown mismatch: ${breakdownTotal} != ${metrics.totalCommissions}`);
  }
  if (!Number.isFinite(metrics.incoming) || metrics.incoming < 0) {
    issues.push('Incoming total is invalid');
  }
  if (!Number.isFinite(metrics.outgoing) || metrics.outgoing < 0) {
    issues.push('Outgoing total is invalid');
  }

  return { valid: issues.length === 0, issues };
}

export function verifyLedgerBalance(
  ledgerEntries: {
    account_type?: string;
    balance_after?: number | string | null;
    created_at?: string;
    account_id?: string | null;
  }[],
  accountType: 'cash_drawer' | 'wallet' | 'instapay',
  expectedBalances: ExpectedLedgerBalance[]
): ReportVerificationResult {
  const matching = ledgerEntries.filter((entry) => entry.account_type === accountType);
  const expectedByAccount = new Map(
    expectedBalances.map((entry) => [entry.accountId ?? 'cash_drawer', roundMoney(entry.balance)])
  );
  const latestByAccount = new Map<string, (typeof matching)[number]>();
  const sorted = [...matching].sort((a, b) => {
    if (!a.created_at || !b.created_at) return 0;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
  for (const entry of sorted) {
    const accountId = entry.account_id ?? 'cash_drawer';
    if (expectedByAccount.has(accountId) && !latestByAccount.has(accountId)) {
      latestByAccount.set(accountId, entry);
    }
  }

  const issues: string[] = [];
  let ledgerTotal = 0;
  let expectedTotal = 0;
  for (const [accountId, expected] of expectedByAccount) {
    expectedTotal = roundMoney(expectedTotal + expected);
    const latest = latestByAccount.get(accountId);
    if (!latest || latest.balance_after == null) {
      if (expected !== 0) issues.push(`No ledger balance is available for account ${accountId}`);
      continue;
    }
    const balance = Number(latest.balance_after);
    if (!Number.isFinite(balance)) {
      issues.push(`Ledger balance is invalid for account ${accountId}`);
      continue;
    }
    ledgerTotal = roundMoney(ledgerTotal + balance);
  }

  if (roundMoney(ledgerTotal) !== roundMoney(expectedTotal)) {
    return {
      valid: false,
      issues: [...issues, `${accountType} ledger balance mismatch: ${ledgerTotal} != ${expectedTotal}`],
    };
  }
  return { valid: issues.length === 0, issues };
}
