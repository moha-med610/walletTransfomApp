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
import { EmptyState, ScreenSkeleton } from '../../components/feedback/FeedbackComponents';
import { spacing } from '../../theme/tokens';
import { useFinancialReportSummaryQuery } from '../../hooks/useFinancialQueries';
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
  const suspendedDrawerDebtBalance = useFinanceStore((s) => s.suspendedDrawerDebtBalance);
  const availableDrawerBalance = useFinanceStore((s) => s.availableDrawerBalance);
  const cashDrawerLedgerBalance = useFinanceStore((s) => s.cashDrawerLedgerBalance);
  const activeSession = useFinanceStore((s) => s.getActiveSession());
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);

  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [serviceFilter, setServiceFilter] = useState<'all' | ServiceType>('all');
  const reportQuery = useFinancialReportSummaryQuery({
    sessionId: scope === 'today' ? activeSession?.id ?? null : null,
    serviceType: serviceFilter === 'all' ? null : serviceFilter,
    allSessions: scope === 'all',
    enabled: hasPermission('view_reports'),
  });
  const reportData = reportQuery.data;

  const balances = useMemo(() => ({
    totalWallets: roundMoney(wallets.reduce((sum, account) => sum + account.grossBalance, 0)),
    totalInsta: roundMoney(instaPay.reduce((sum, account) => sum + account.grossBalance, 0)),
  }), [wallets, instaPay]);

  const verification = useMemo(() => {
    if (!reportData) return { valid: false, issues: [t('error')] };
    const totals = verifyReportTotals({
      commWithdrawal: reportData.withdrawalCommissions,
      commDeposit: reportData.depositCommissions,
      totalCommissions: reportData.totalCommissions,
      incoming: reportData.cashIn,
      outgoing: reportData.cashOut,
    });
    const ledgerSnapshots = [
      {
        account_type: 'cash_drawer',
        account_id: null,
        balance_after: cashDrawerLedgerBalance,
      },
      ...wallets.map((wallet) => ({
        account_type: 'wallet',
        account_id: wallet.id,
        balance_after: wallet.ledgerBalance,
      })),
      ...instaPay.map((account) => ({
        account_type: 'instapay',
        account_id: account.id,
        balance_after: account.ledgerBalance,
      })),
    ];

    const ledgerChecks = [
      verifyLedgerBalance(ledgerSnapshots, 'cash_drawer', [
        { accountId: null, balance: cashDrawerBalance },
      ]),
      verifyLedgerBalance(
        ledgerSnapshots,
        'wallet',
        wallets.map((wallet) => ({ accountId: wallet.id, balance: wallet.grossBalance }))
      ),
      verifyLedgerBalance(
        ledgerSnapshots,
        'instapay',
        instaPay.map((account) => ({ accountId: account.id, balance: account.grossBalance }))
      ),
    ];
    return {
      valid: totals.valid && ledgerChecks.every((check) => check.valid),
      issues: [
        ...totals.issues,
        ...ledgerChecks.flatMap((check) => check.issues),
      ],
    };
  }, [reportData, cashDrawerLedgerBalance, cashDrawerBalance, wallets, instaPay, t]);

  const report = reportData
    ? {
        ...balances,
        totalDebtAmt: reportData.totalDebt,
        totalCreditAmt: reportData.totalCredit,
        totalWithdrawalsAmt: reportData.totalWithdrawals,
        totalDepositsAmt: reportData.totalDeposits,
        incoming: reportData.cashIn,
        outgoing: reportData.cashOut,
        commWithdrawal: reportData.withdrawalCommissions,
        commDeposit: reportData.depositCommissions,
        totalCommissions: reportData.totalCommissions,
      }
    : null;

  const buildExportData = (): ReportExportData => {
    if (!report) throw new Error(t('error'));
    return {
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
        { label: t('grossDrawerBalance'), value: formatCurrency(cashDrawerBalance, language) },
        { label: t('suspendedDebtBalance'), value: formatCurrency(suspendedDrawerDebtBalance, language) },
        { label: t('availableDrawerBalance'), value: formatCurrency(availableDrawerBalance, language) },
        { label: t('grossWalletBalance'), value: formatCurrency(report.totalWallets, language) },
        { label: t('instapayBalance'), value: formatCurrency(report.totalInsta, language) },
        { label: t('totalDebt'), value: formatCurrency(report.totalDebtAmt, language) },
        { label: t('totalCredit'), value: formatCurrency(report.totalCreditAmt, language) },
        { label: t('totalWithdrawals'), value: formatCurrency(report.totalWithdrawalsAmt, language) },
        { label: t('totalDeposits'), value: formatCurrency(report.totalDepositsAmt, language) },
        { label: t('totalIncoming'), value: formatCurrency(report.incoming, language) },
        { label: t('totalOutgoing'), value: formatCurrency(report.outgoing, language) },
        { label: t('withdrawalCommissions'), value: formatCurrency(report.commWithdrawal, language) },
        { label: t('depositCommissions'), value: formatCurrency(report.commDeposit, language) },
        { label: t('totalCommissions'), value: formatCurrency(report.totalCommissions, language) },
      ],
    };
  };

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

  if (reportQuery.isLoading) {
    return <ScreenSkeleton variant="report" />;
  }
  if (reportQuery.isError || !report) {
    return (
      <ScreenContainer>
        <ScreenHeader title={t('reportsTitle')} />
        <EmptyState
          icon={<ShieldAlert size={28} color={colors.danger} />}
          title={t('error')}
          description={reportQuery.error instanceof Error ? reportQuery.error.message : t('error')}
        />
        <AppButton label={t('retry')} onPress={() => void reportQuery.refetch()} />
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
        <MetricRow label={t('grossDrawerBalance')} value={formatCurrency(cashDrawerBalance, language)} rowDir={rowDir} />
        <MetricRow label={t('suspendedDebtBalance')} value={formatCurrency(suspendedDrawerDebtBalance, language)} valueColor={colors.warning} rowDir={rowDir} />
        <MetricRow label={t('availableDrawerBalance')} value={formatCurrency(availableDrawerBalance, language)} valueColor={colors.success} rowDir={rowDir} />
        <MetricRow label={t('grossWalletBalance')} value={formatCurrency(report.totalWallets, language)} rowDir={rowDir} />
        <MetricRow label={t('instapayBalance')} value={formatCurrency(report.totalInsta, language)} rowDir={rowDir} />
      </AppCard>

      {/* Transaction Stats */}
      <AppCard style={styles.card}>
        <AppText variant="titleMedium" weight="bold">
          {t('transactionStats')}
        </AppText>
        <MetricRow label={t('totalDebt')} value={formatCurrency(report.totalDebtAmt, language)} valueColor={colors.warning} rowDir={rowDir} />
        <MetricRow label={t('totalCredit')} value={formatCurrency(report.totalCreditAmt, language)} valueColor={colors.primary} rowDir={rowDir} />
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
