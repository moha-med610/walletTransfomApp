import { describe, expect, it } from 'vitest';
import { calculateCommission, computeTransactionSummary } from '../../src/domain/commission';
import { verifyLedgerBalance, verifyReportTotals } from '../../src/domain/reportVerification';
import { buildReportPdfFilename, buildReportPdfHtml } from '../../src/domain/reportPdf';

describe('financial calculations', () => {
  it('calculates fees at the commission thresholds', () => {
    expect(calculateCommission('withdrawal', 999.99)).toBe(5);
    expect(calculateCommission('withdrawal', 1000)).toBe(10);
    expect(calculateCommission('withdrawal', 1000.01)).toBe(20);
    expect(calculateCommission('deposit', 500)).toBe(5);
    expect(calculateCommission('deposit', 500.01)).toBe(0);
    expect(calculateCommission('transfer', 100)).toBe(0);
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
        commTransfer: 2,
        totalCommissions: 17,
        incoming: 100,
        outgoing: 80,
      }).valid
    ).toBe(true);
    expect(
      verifyReportTotals({
        commWithdrawal: 10,
        commDeposit: 5,
        commTransfer: 2,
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
});
