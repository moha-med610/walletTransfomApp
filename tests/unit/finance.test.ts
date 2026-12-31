import { describe, expect, it } from 'vitest';
import { calculateCommission, computeTransactionSummary } from '../../src/domain/commission';
import { verifyLedgerBalance, verifyReportTotals } from '../../src/domain/reportVerification';
import { buildReportPdfFilename, buildReportPdfHtml, buildTransactionsPdfHtml } from '../../src/domain/reportPdf';
import { createTransactionPdfReport } from '../../src/domain/transactionPdfReport';
import { createTransactionSchema } from '../../src/domain/validation';
import { TransactionRecord } from '../../src/domain/types';

describe('financial calculations', () => {
  it('calculates fees at the commission thresholds', () => {
    expect(calculateCommission('withdrawal', 999.99)).toBe(5);
    expect(calculateCommission('withdrawal', 1000)).toBe(10);
    expect(calculateCommission('withdrawal', 1000.01)).toBe(20);
    expect(calculateCommission('deposit', 500)).toBe(5);
    expect(calculateCommission('deposit', 500.01)).toBe(0);
  });

  it('keeps negative and non-finite amounts from producing financial movement', () => {
    expect(calculateCommission('withdrawal', -10)).toBe(0);
    expect(computeTransactionSummary('withdrawal', Number.NaN, 5)).toEqual({
      amount: 0,
      commission: 5,
      netAmount: 0,
      isCashOut: true,
    });
  });
});

describe('report verification', () => {
  it('flags totals that do not match their commission breakdown', () => {
    expect(
      verifyReportTotals({
        commWithdrawal: 10,
        commDeposit: 5,
        totalCommissions: 15,
        incoming: 100,
        outgoing: 80,
      }).valid
    ).toBe(true);
    expect(
      verifyReportTotals({
        commWithdrawal: 10,
        commDeposit: 5,
        totalCommissions: 18,
        incoming: 100,
        outgoing: 80,
      }).valid
    ).toBe(false);
  });

  it('sums the latest ledger balance for each reported account', () => {
    const entries = [
      {
        account_type: 'wallet',
        account_id: 'wallet-1',
        balance_after: '10.00',
        created_at: '2026-12-29T10:00:00.000Z',
      },
      {
        account_type: 'wallet',
        account_id: 'wallet-1',
        balance_after: '12.00',
        created_at: '2026-12-29T11:00:00.000Z',
      },
      {
        account_type: 'wallet',
        account_id: 'wallet-2',
        balance_after: '3.00',
        created_at: '2026-12-29T11:00:00.000Z',
      },
    ];

    expect(
      verifyLedgerBalance(entries, 'wallet', [
        { accountId: 'wallet-1', balance: 12 },
        { accountId: 'wallet-2', balance: 3 },
      ]).valid
    ).toBe(true);
    expect(
      verifyLedgerBalance(entries, 'wallet', [
        { accountId: 'wallet-1', balance: 12 },
        { accountId: 'wallet-2', balance: 3.01 },
      ]).valid
    ).toBe(false);
  });
});

describe('PDF report HTML', () => {
  it('renders report data safely with automatic direction for Arabic and English text', () => {
    const html = buildReportPdfHtml({
      title: 'تقرير <اليوم>',
      generatedAt: '2026-12-29T10:00:00.000Z',
      scopeLabel: 'التقرير اليومي',
      serviceLabel: 'كل الخدمات',
      metrics: [{ label: 'الرصيد', value: '1,250 EGP & more' }],
    });

    expect(html).toContain('<html lang="en" dir="auto">');
    expect(html).toContain('تقرير &lt;اليوم&gt;');
    expect(html).toContain('<td dir="auto">الرصيد</td>');
    expect(html).toContain('1,250 EGP &amp; more');
    expect(html).not.toContain('1,250 EGP & more');
  });

  it('uses the Cairo report date and time in the PDF filename', () => {
    expect(buildReportPdfFilename('2026-12-29T22:30:00.123Z')).toBe(
      'report-2026-12-30_00-30-00-123.pdf'
    );
  });

  it('renders every transaction, debt/credit settlements, and safe Arabic RTL table content', () => {
    const transaction = (overrides: Partial<TransactionRecord>): TransactionRecord => ({
      id: 'tx-1',
      companyId: 'company-1',
      sessionId: 'session-1',
      receivedSessionId: null,
      serviceType: 'wallet',
      transactionType: 'deposit',
      accountId: 'wallet-1',
      accountName: 'Main Wallet',
      customerName: 'Customer',
      customerPhone: null,
      amount: 500,
      settledAmount: 0,
      remainingAmount: 500,
      calculatedCommission: 5,
      commission: 5,
      commissionOverridden: false,
      commissionOverrideReason: null,
      status: 'completed',
      originalTransactionDate: '2026-12-29T10:00:00.000Z',
      updatedAt: '2026-12-29T10:00:00.000Z',
      receivedAt: null,
      settledAt: null,
      settledBy: null,
      notes: 'Safe note',
      createdById: 'user-1',
      createdByName: 'Cashier',
      statusHistory: [],
      adjustments: [],
      settlementHistory: [],
      ...overrides,
    });
    const pendingDebt = transaction({
      id: 'tx-debt',
      transactionType: 'withdrawal',
      status: 'not_received_cash',
      amount: 80,
      settledAmount: 20,
      settlementHistory: [{
        id: 'settlement-1',
        amount: 20,
        settledBy: 'Cashier',
        settledAt: '2026-12-29T11:00:00.000Z',
        sessionId: 'session-1',
      }],
      notes: '<script>bad</script>',
    });
    const cancelledWithdrawal = transaction({
      id: 'tx-cancelled',
      transactionType: 'withdrawal',
      status: 'cancelled',
      amount: 100,
    });
    const report = createTransactionPdfReport(
      [transaction({}), pendingDebt, cancelledWithdrawal],
      'ar',
      {
        title: 'تقرير العمليات',
        scopeLabel: 'كل العمليات',
        transactionCountLabel: 'عدد العمليات',
        totalDepositsLabel: 'إجمالي الإيداعات',
        totalWithdrawalsLabel: 'إجمالي السحوبات',
        transactionIdLabel: 'رقم العملية',
        customerNameLabel: 'اسم العميل',
        transactionTypeLabel: 'النوع',
        transactionAmountLabel: 'المبلغ',
        transactionAccountLabel: 'المحفظة',
        transactionDateLabel: 'التاريخ',
        transactionTimeLabel: 'الوقت',
        transactionStatusLabel: 'الحالة',
        transactionNotesLabel: 'ملاحظات',
        debtLabel: 'دين - لم يتم الاستلام',
        creditLabel: 'آجل - لم يتم الاستلام',
        debtSettlementLabel: 'تسوية دين',
        creditCollectionLabel: 'تحصيل آجل',
        settlementStatusLabel: 'تمت التسوية',
        serviceLabel: () => 'محفظة',
        typeLabel: (type) => type,
        statusLabel: (status) => status,
      }
    );
    const html = buildTransactionsPdfHtml(report);

    expect(report.totals.transactionCount).toBe(3);
    expect(report.totals.deposits).toContain('500');
    expect(report.totals.withdrawals).toContain('0');
    expect(report.rows).toHaveLength(4);
    expect(report.rows[0].customerName).toBe('Customer');
    expect(report.rows[0].time).not.toBe('');
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain('settlement-1');
    expect(html).toContain('اسم العميل');
    expect(html).toContain('Customer');
    expect(html).toContain(report.rows[0].time);
    expect(html).toContain('دين - لم يتم الاستلام');
    expect(html).toContain('&lt;script&gt;bad&lt;/script&gt;');
    expect(html).toContain('counter(page)');
    expect(html).not.toContain('<script>bad</script>');
  });
});

describe('unreceived transaction customer validation', () => {
  it.each(['deposit', 'withdrawal'] as const)(
    'requires a non-blank customer name for an unreceived %s',
    (transactionType) => {
      const result = createTransactionSchema.safeParse({
        serviceType: 'wallet',
        transactionType,
        accountId: 'wallet-1',
        customerName: '   ',
        amount: '100',
        transactionStatus: 'not_received_cash',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toContainEqual(expect.objectContaining({
          message: 'pending_customer_name_required',
          path: ['customerName'],
        }));
      }
    }
  );

  it('allows a blank customer name for a received transaction', () => {
    const result = createTransactionSchema.safeParse({
      serviceType: 'wallet',
      transactionType: 'deposit',
      accountId: 'wallet-1',
      customerName: '   ',
      amount: '100',
      transactionStatus: 'received_cash',
    });

    expect(result.success).toBe(true);
  });
});
