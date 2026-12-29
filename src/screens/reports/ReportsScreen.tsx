import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { BarChart3, Download, FileSpreadsheet, ShieldAlert } from 'lucide-react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { formatCurrency } from '../../utils/format';
import { roundMoney } from '../../domain/commission';
import { ServiceType } from '../../domain/types';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppButton } from '../../components/ui/AppButton';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { EmptyState } from '../../components/feedback/FeedbackComponents';
import { spacing } from '../../theme/tokens';
import { useLedgerQuery } from '../../hooks/useFinancialQueries';
import {
  exportCsvReport,
  exportPdfReport,
  verifyLedgerBalance,
  verifyReportTotals,
  ReportExportData,
} from '../../services/reportExportService';

export function ReportsScreen() {
  const { colors, t, language, rowDir } = useAppTheme();
  const hasPermission = useFinanceStore((s) => s.hasPermission);
  const wallets = useFinanceStore((s) => s.wallets);
  const instaPay = useFinanceStore((s) => s.instaPayAccounts);
  const cashDrawerBalance = useFinanceStore((s) => s.cashDrawerBalance);
  const transactions = useFinanceStore((s) => s.transactions);
  const activeSession = useFinanceStore((s) => s.getActiveSession());
  const ledgerQuery = useLedgerQuery(hasPermission('view_reports'));
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);

  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [serviceFilter, setServiceFilter] = useState<'all' | ServiceType>('all');

  const report = useMemo(() => {
    const filtered = transactions.filter((tx) => {
      if (tx.status === 'cancelled') return false;
      if (serviceFilter !== 'all' && tx.serviceType !== serviceFilter) return false;
      if (scope === 'today' && activeSession) {
        return tx.sessionId === activeSession.id || tx.receivedSessionId === activeSession.id;
      }
      return true;
    });

    const transfers = filtered.filter((tx) => tx.transactionType === 'transfer');
    const receivedTransfers = transfers.filter((tx) => tx.status === 'received_cash');
    const pendingTransfers = transactions.filter((tx) => tx.status === 'not_received_cash');
    const withdrawals = filtered.filter((tx) => tx.transactionType === 'withdrawal');
    const deposits = filtered.filter((tx) => tx.transactionType === 'deposit');

    const realized = filtered.filter((tx) => tx.status !== 'not_received_cash');
    const commWithdrawal = realized
      .filter((tx) => tx.transactionType === 'withdrawal')
      .reduce((s, x) => s + x.commission, 0);
    const commDeposit = realized
      .filter((tx) => tx.transactionType === 'deposit')
      .reduce((s, x) => s + x.commission, 0);
    const commTransfer = realized
      .filter((tx) => tx.transactionType === 'transfer')
      .reduce((s, x) => s + x.commission, 0);

    let incoming = 0;
    let outgoing = 0;
    realized.forEach((tx) => {
      if (tx.transactionType === 'withdrawal') {
        incoming += tx.amount;
        outgoing += Math.max(0, tx.amount - tx.commission);
      } else {
        incoming += tx.amount + tx.commission;
        outgoing += tx.amount;
      }
    });

    return {
      totalWallets: roundMoney(wallets.filter((w) => w.isActive).reduce((s, w) => s + w.currentBalance, 0)),
      totalInsta: roundMoney(instaPay.filter((a) => a.isActive).reduce((s, a) => s + a.currentBalance, 0)),
      totalTransfersAmt: roundMoney(transfers.reduce((s, x) => s + x.amount, 0)),
      receivedTransfersAmt: roundMoney(receivedTransfers.reduce((s, x) => s + x.amount, 0)),
      pendingTransfersAmt: roundMoney(pendingTransfers.reduce((s, x) => s + x.amount, 0)),
      totalWithdrawalsAmt: roundMoney(withdrawals.reduce((s, x) => s + x.amount, 0)),
      totalDepositsAmt: roundMoney(deposits.reduce((s, x) => s + x.amount, 0)),
      incoming: roundMoney(incoming),
      outgoing: roundMoney(outgoing),
      commWithdrawal: roundMoney(commWithdrawal),
      commDeposit: roundMoney(commDeposit),
      commTransfer: roundMoney(commTransfer),
      totalCommissions: roundMoney(commWithdrawal + commDeposit + commTransfer),
    };
  }, [transactions, wallets, instaPay, scope, serviceFilter, activeSession]);

  const verification = useMemo(() => {
    const totals = verifyReportTotals(report);
    if (!ledgerQuery.data) return totals;

    const ledgerChecks = [
      verifyLedgerBalance(ledgerQuery.data, 'cash_drawer', [
        { accountId: null, balance: cashDrawerBalance },
      ]),
      verifyLedgerBalance(
        ledgerQuery.data,
        'wallet',
        wallets
          .filter((wallet) => wallet.isActive)
          .map((wallet) => ({ accountId: wallet.id, balance: wallet.currentBalance }))
      ),
      verifyLedgerBalance(
        ledgerQuery.data,
        'instapay',
        instaPay
          .filter((account) => account.isActive)
          .map((account) => ({ accountId: account.id, balance: account.currentBalance }))
      ),
    ];
    return {
      valid: totals.valid && ledgerChecks.every((check) => check.valid),
      issues: [
        ...totals.issues,
        ...ledgerChecks.flatMap((check) => check.issues),
      ],
    };
  }, [report, ledgerQuery.data, cashDrawerBalance, wallets, instaPay]);

  const buildExportData = (): ReportExportData => ({
    title: t('reportsTitle'),
    generatedAt: new Date().toISOString(),
    scopeLabel: scope === 'today' ? t('dailyReport') : t('allDates'),
    serviceLabel:
      serviceFilter === 'all'
        ? t('all')
        : serviceFilter === 'wallet'
          ? t('wallet')
          : t('instapay'),
    metrics: [
      { label: t('cashInDrawer'), value: formatCurrency(cashDrawerBalance, language) },
      { label: t('totalWalletBalances'), value: formatCurrency(report.totalWallets, language) },
      { label: t('instapayBalance'), value: formatCurrency(report.totalInsta, language) },
      { label: t('totalTransfers'), value: formatCurrency(report.totalTransfersAmt, language) },
      { label: t('receivedTransfers'), value: formatCurrency(report.receivedTransfersAmt, language) },
      { label: t('pendingTransfers'), value: formatCurrency(report.pendingTransfersAmt, language) },
      { label: t('totalWithdrawals'), value: formatCurrency(report.totalWithdrawalsAmt, language) },
      { label: t('totalDeposits'), value: formatCurrency(report.totalDepositsAmt, language) },
      { label: t('totalIncoming'), value: formatCurrency(report.incoming, language) },
      { label: t('totalOutgoing'), value: formatCurrency(report.outgoing, language) },
      { label: t('withdrawalCommissions'), value: formatCurrency(report.commWithdrawal, language) },
      { label: t('depositCommissions'), value: formatCurrency(report.commDeposit, language) },
      { label: t('transferCommissions'), value: formatCurrency(report.commTransfer, language) },
      { label: t('totalCommissions'), value: formatCurrency(report.totalCommissions, language) },
    ],
  });

  const handleCsvExport = async () => {
    if (!verification.valid) {
      Alert.alert(t('reportVerificationFailed'), verification.issues.join('\n'));
      return;
    }
    setExporting('csv');
    try {
      await exportCsvReport(buildExportData());
    } catch (error) {
      Alert.alert(t('exportFailed'), error instanceof Error ? error.message : String(error));
    } finally {
      setExporting(null);
    }
  };

  const handlePdfExport = async () => {
    if (!verification.valid) {
      Alert.alert(t('reportVerificationFailed'), verification.issues.join('\n'));
      return;
    }
    setExporting('pdf');
    try {
      await exportPdfReport(buildExportData());
    } catch (error) {
      Alert.alert(t('exportFailed'), error instanceof Error ? error.message : String(error));
    } finally {
      setExporting(null);
    }
  };

  if (!hasPermission('view_reports')) {
    return (
      <ScreenContainer>
        <ScreenHeader title={t('reportsTitle')} />
        <EmptyState
          icon={<ShieldAlert size={28} color={colors.danger} />}
          title={t('reportsTitle')}
          description={t('reportsRestricted')}
        />
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      <ScreenHeader title={t('reportsTitle')} />

      <View style={styles.filters}>
        <SegmentedControl
          value={scope}
          onChange={setScope}
          options={[
            { value: 'today', label: t('dailyReport') },
            { value: 'all', label: t('allDates') },
          ]}
        />
        <SegmentedControl
          value={serviceFilter}
          onChange={setServiceFilter}
          options={[
            { value: 'all', label: t('all') },
            { value: 'wallet', label: t('wallet') },
            { value: 'instapay', label: t('instapay') },
          ]}
        />
      </View>

      {/* Net Commission Hero */}
      <AppCard tone="primary" style={styles.heroCard}>
        <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
          <AppText variant="body" color="rgba(255,255,255,0.88)">
            {t('netCommissions')}
          </AppText>
          <BarChart3 size={20} color="#FFFFFF" />
        </View>
        <AppText variant="hero" color="#FFFFFF" numeric>
          {formatCurrency(report.totalCommissions, language)}
        </AppText>
      </AppCard>

      {/* Balances */}
      <AppCard style={styles.card}>
        <AppText variant="titleMedium" weight="bold">
          {t('financialBalances')}
        </AppText>
        <MetricRow label={t('cashInDrawer')} value={formatCurrency(cashDrawerBalance, language)} rowDir={rowDir} />
        <MetricRow label={t('totalWalletBalances')} value={formatCurrency(report.totalWallets, language)} rowDir={rowDir} />
        <MetricRow label={t('instapayBalance')} value={formatCurrency(report.totalInsta, language)} rowDir={rowDir} />
      </AppCard>

      {/* Transaction Stats */}
      <AppCard style={styles.card}>
        <AppText variant="titleMedium" weight="bold">
          {t('transactionStats')}
        </AppText>
        <MetricRow label={t('totalTransfers')} value={formatCurrency(report.totalTransfersAmt, language)} rowDir={rowDir} />
        <MetricRow label={t('receivedTransfers')} value={formatCurrency(report.receivedTransfersAmt, language)} valueColor={colors.success} rowDir={rowDir} />
        <MetricRow label={t('pendingTransfers')} value={formatCurrency(report.pendingTransfersAmt, language)} valueColor={colors.warning} rowDir={rowDir} />
        <MetricRow label={t('totalWithdrawals')} value={formatCurrency(report.totalWithdrawalsAmt, language)} rowDir={rowDir} />
        <MetricRow label={t('totalDeposits')} value={formatCurrency(report.totalDepositsAmt, language)} rowDir={rowDir} />
        <MetricRow label={t('totalIncoming')} value={formatCurrency(report.incoming, language)} valueColor={colors.success} rowDir={rowDir} />
        <MetricRow label={t('totalOutgoing')} value={formatCurrency(report.outgoing, language)} valueColor={colors.danger} rowDir={rowDir} />
      </AppCard>

      {/* Commission Breakdown */}
      <AppCard style={styles.card}>
        <AppText variant="titleMedium" weight="bold">
          {t('commissionsBreakdown')}
        </AppText>
        <MetricRow label={t('withdrawalCommissions')} value={formatCurrency(report.commWithdrawal, language)} rowDir={rowDir} />
        <MetricRow label={t('depositCommissions')} value={formatCurrency(report.commDeposit, language)} rowDir={rowDir} />
        <MetricRow label={t('transferCommissions')} value={formatCurrency(report.commTransfer, language)} rowDir={rowDir} />
        <MetricRow label={t('totalCommissions')} value={formatCurrency(report.totalCommissions, language)} valueColor={colors.primary} rowDir={rowDir} />
      </AppCard>

      {/* Export Buttons */}
      <View style={[styles.exportRow, { flexDirection: rowDir }]}>
        <AppButton
          label={t('exportCsv')}
          variant="outline"
          leftIcon={<FileSpreadsheet size={16} color={colors.primary} />}
          loading={exporting === 'csv'}
          disabled={exporting !== null}
          onPress={handleCsvExport}
          style={styles.flex1}
        />
        <AppButton
          label={t('exportPdf')}
          leftIcon={<Download size={16} color="#FFFFFF" />}
          loading={exporting === 'pdf'}
          disabled={exporting !== null}
          onPress={handlePdfExport}
          style={styles.flex1}
        />
      </View>
    </ScreenContainer>
  );
}

function MetricRow({
  label,
  value,
  valueColor,
  rowDir,
}: {
  label: string;
  value: string;
  valueColor?: string;
  rowDir: 'row' | 'row-reverse';
}) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.metricRow, { flexDirection: rowDir, borderBottomColor: colors.divider }]}>
      <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.metricLabel}>
        {label}
      </AppText>
      <AppText
        variant="body"
        weight="bold"
        numeric
        numberOfLines={1}
        color={valueColor ?? colors.textPrimary}
        style={styles.metricValue}
      >
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  filters: { gap: spacing.sm, marginBottom: spacing.md },
  heroCard: { padding: spacing.xl, gap: spacing.xs, marginBottom: spacing.md },
  card: { gap: spacing.xs, marginBottom: spacing.md },
  rowBetween: { alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  metricRow: {
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 7,
    borderBottomWidth: 1,
    gap: spacing.sm,
  },
  metricLabel: { flex: 1, minWidth: 0 },
  metricValue: { flexShrink: 1, maxWidth: '55%' },
  exportRow: { gap: spacing.md, marginTop: spacing.sm },
  flex1: { flex: 1, minWidth: 0 },
});
