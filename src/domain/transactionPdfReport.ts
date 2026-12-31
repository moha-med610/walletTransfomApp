import { AppLanguage, TransactionRecord } from './types';
import { TransactionsPdfReport } from './reportPdf';
import { formatCurrency, formatDateCairo, formatDateTimeCairo, formatTimeCairo } from '../utils/format';

export interface TransactionPdfLabels {
  title: string;
  scopeLabel: string;
  transactionCountLabel: string;
  totalDepositsLabel: string;
  totalWithdrawalsLabel: string;
  transactionIdLabel: string;
  customerNameLabel: string;
  transactionTypeLabel: string;
  transactionAmountLabel: string;
  transactionAccountLabel: string;
  transactionDateLabel: string;
  transactionTimeLabel: string;
  transactionStatusLabel: string;
  transactionNotesLabel: string;
  debtLabel: string;
  creditLabel: string;
  debtSettlementLabel: string;
  creditCollectionLabel: string;
  settlementStatusLabel: string;
  serviceLabel(service: TransactionRecord['serviceType']): string;
  typeLabel(type: TransactionRecord['transactionType']): string;
  statusLabel(status: TransactionRecord['status']): string;
}

export function createTransactionPdfReport(
  transactions: TransactionRecord[],
  language: AppLanguage,
  labels: TransactionPdfLabels,
  scopeLabel = labels.scopeLabel
): TransactionsPdfReport {
  const rows: TransactionsPdfReport['rows'] = [];

  for (const transaction of transactions) {
    rows.push({
      transactionId: transaction.id,
      customerName: transaction.customerName?.trim() ?? '',
      type: transaction.status === 'not_received_cash'
        ? transaction.transactionType === 'withdrawal' ? labels.debtLabel : labels.creditLabel
        : labels.typeLabel(transaction.transactionType),
      amount: formatCurrency(transaction.amount, language),
      account: `${transaction.accountName} (${labels.serviceLabel(transaction.serviceType)})`,
      date: formatDateCairo(transaction.originalTransactionDate, language),
      time: formatTimeCairo(transaction.originalTransactionDate, language),
      status: labels.statusLabel(transaction.status),
      notes: transaction.notes ?? '',
    });

    for (const settlement of transaction.settlementHistory) {
      rows.push({
        transactionId: settlement.id,
        customerName: transaction.customerName?.trim() ?? '',
        type: transaction.transactionType === 'withdrawal'
          ? labels.debtSettlementLabel
          : labels.creditCollectionLabel,
        amount: formatCurrency(settlement.amount, language),
        account: `${transaction.accountName} (${labels.serviceLabel(transaction.serviceType)})`,
        date: formatDateCairo(settlement.settledAt, language),
        time: formatTimeCairo(settlement.settledAt, language),
        status: labels.settlementStatusLabel,
        notes: `${transaction.id} — ${settlement.settledBy}`,
      });
    }
  }

  const completedTransactions = transactions.filter(
    (transaction) => transaction.status === 'received_cash' || transaction.status === 'completed'
  );
  const deposits = completedTransactions
    .filter((transaction) => transaction.transactionType === 'deposit')
    .reduce((total, transaction) => total + transaction.amount, 0);
  const withdrawals = completedTransactions
    .filter((transaction) => transaction.transactionType === 'withdrawal')
    .reduce((total, transaction) => total + transaction.amount, 0);

  return {
    language,
    title: labels.title,
    generatedAt: formatDateTimeCairo(new Date().toISOString(), language),
    scopeLabel,
    columns: {
      transactionId: labels.transactionIdLabel,
      customerName: labels.customerNameLabel,
      type: labels.transactionTypeLabel,
      amount: labels.transactionAmountLabel,
      account: labels.transactionAccountLabel,
      date: labels.transactionDateLabel,
      time: labels.transactionTimeLabel,
      status: labels.transactionStatusLabel,
      notes: labels.transactionNotesLabel,
    },
    totals: {
      transactionCount: transactions.length,
      deposits: formatCurrency(deposits, language),
      withdrawals: formatCurrency(withdrawals, language),
    },
    totalLabels: {
      transactionCount: labels.transactionCountLabel,
      deposits: labels.totalDepositsLabel,
      withdrawals: labels.totalWithdrawalsLabel,
    },
    rows,
  };
}
