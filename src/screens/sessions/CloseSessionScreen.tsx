import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { useCloseSessionMutation } from '../../hooks/useSessionQueries';
import { formatCurrency } from '../../utils/format';
import { roundMoney } from '../../domain/commission';
import { useFinancialReportSummaryQuery } from '../../hooks/useFinancialQueries';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { AppText } from '../../components/ui/AppText';
import { spacing } from '../../theme/tokens';
import { workspaceService } from '../../services/workspaceService';
import type { TranslationKey } from '../../i18n/translations';

type Props = NativeStackScreenProps<RootStackParamList, 'CloseSession'>;

export function CloseSessionScreen({ navigation }: Props) {
  const { colors, t, language, rowDir } = useAppTheme();
  const activeSession = useFinanceStore((s) => s.getActiveSession());
  const allWallets = useFinanceStore((s) => s.wallets);
  const allInstaPay = useFinanceStore((s) => s.instaPayAccounts);
  const wallets = useMemo(() => allWallets.filter((w) => w.isActive), [allWallets]);
  const instaPay = useMemo(() => allInstaPay.filter((a) => a.isActive), [allInstaPay]);
  const cashDrawerBalance = useFinanceStore((s) => s.cashDrawerBalance);
  const suspendedDrawerDebtBalance = useFinanceStore((s) => s.suspendedDrawerDebtBalance);
  const availableDrawerBalance = useFinanceStore((s) => s.availableDrawerBalance);
  const closeSessionMutation = useCloseSessionMutation();
  const financialSummary = useFinancialReportSummaryQuery({
    sessionId: activeSession?.id ?? null,
    serviceType: null,
    allSessions: false,
    enabled: Boolean(activeSession),
  });

  const [closingCash, setClosingCash] = useState(String(cashDrawerBalance));
  const [cashReason, setCashReason] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmingClose, setConfirmingClose] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const balanceTotals = useMemo(() => ({
    grossWallets: roundMoney(wallets.reduce((sum, account) => sum + account.grossBalance, 0)),
    grossInstaPay: roundMoney(instaPay.reduce((sum, account) => sum + account.grossBalance, 0)),
  }), [wallets, instaPay]);

  if (!activeSession) {
    return (
      <ScreenContainer>
        <ScreenHeader title={t('closeFinancialDay')} onBack={() => navigation.goBack()} />
        <AppText>{t('noSessionErrorBody')}</AppText>
      </ScreenContainer>
    );
  }

  const closeDay = async () => {
    if (isClosing) return;
    setIsClosing(true);

    let closingCashDrawer: number;
    let closingWallets: typeof wallets;
    let closingInstaPay: typeof instaPay;
    try {
      try {
        await workspaceService.refreshCurrent();
        const refreshedState = useFinanceStore.getState();
        const currentSession = refreshedState.getActiveSession();
        if (currentSession?.id !== activeSession.id) {
          throw new Error(t('closeSessionChanged'));
        }
        const requestedCash = Number(closingCash) || cashDrawerBalance;
        const isUsingCurrentCashBalance = requestedCash === cashDrawerBalance;
        closingCashDrawer = isUsingCurrentCashBalance
          ? refreshedState.cashDrawerBalance
          : requestedCash;
        if (closingCashDrawer < refreshedState.suspendedDrawerDebtBalance) {
          throw new Error(t('drawerBalanceBelowSuspendedDebt'));
        }
        if (
          closingCashDrawer !== refreshedState.cashDrawerBalance
          && !cashReason.trim()
        ) {
          throw new Error(t('cashAdjustmentReasonRequired'));
        }
        closingWallets = refreshedState.wallets.filter((wallet) => wallet.isActive);
        closingInstaPay = refreshedState.instaPayAccounts.filter((account) => account.isActive);
      } catch (error) {
        Alert.alert(t('error'), getCloseErrorMessage(error, t));
        return;
      }

      let res;
      try {
        res = await closeSessionMutation.mutateAsync({
          sessionId: activeSession.id,
          closingCashDrawer,
          cashAdjustmentReason: cashReason.trim() || undefined,
          accountClosings: [
            ...closingWallets.map((w) => ({
              accountId: w.id,
              accountType: 'wallet' as const,
              closingBalance: w.grossBalance,
            })),
            ...closingInstaPay.map((a) => ({
              accountId: a.id,
              accountType: 'instapay' as const,
              closingBalance: a.grossBalance,
            })),
          ],
          notes: notes.trim() || undefined,
        });
      } catch (error) {
        Alert.alert(t('error'), getCloseErrorMessage(error, t));
        return;
      }

      if (res.ok) {
        Alert.alert(t('success'), [t('dayCloseSuccess'), res.warning].filter(Boolean).join('\n'));
        navigation.goBack();
      } else {
        Alert.alert(t('error'), getCloseErrorMessage(res.error ?? t('closeDayFailed'), t));
      }
    } finally {
      setIsClosing(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t('closeFinancialDay')}
        subtitle={activeSession.sessionDate}
        onBack={() => navigation.goBack()}
      />

      <AppCard style={styles.card}>
        <AppText variant="titleMedium" weight="bold">
          {t('transactionStats')}
        </AppText>
        {financialSummary.isLoading ? (
          <AppText variant="caption" color={colors.textSecondary}>{t('loading')}</AppText>
        ) : financialSummary.isError || !financialSummary.data ? (
          <View style={styles.summaryError}>
            <AppText variant="caption" color={colors.danger}>
              {financialSummary.error instanceof Error ? financialSummary.error.message : t('error')}
            </AppText>
            <AppButton label={t('retry')} size="sm" variant="outline" onPress={() => void financialSummary.refetch()} />
          </View>
        ) : (
          <>
            <SummaryLine label={t('totalWithdrawals')} value={formatCurrency(financialSummary.data.totalWithdrawals, language)} rowDir={rowDir} />
            <SummaryLine label={t('totalDeposits')} value={formatCurrency(financialSummary.data.totalDeposits, language)} rowDir={rowDir} />
            <SummaryLine label={t('outstandingDebtCount')} value={String(financialSummary.data.debtCount)} rowDir={rowDir} />
            <SummaryLine label={t('outstandingCreditCount')} value={String(financialSummary.data.creditCount)} rowDir={rowDir} />
            <SummaryLine
              label={t('netCommissions')}
              value={formatCurrency(financialSummary.data.totalCommissions, language)}
              valueColor={colors.primary}
              rowDir={rowDir}
            />
          </>
        )}
      </AppCard>

      <AppCard style={styles.card}>
        <AppText variant="titleMedium" weight="bold">
          {t('closingBalances')}
        </AppText>
        <SummaryLine
          label={t('grossDrawerBalance')}
          value={formatCurrency(cashDrawerBalance, language)}
          rowDir={rowDir}
        />
        <SummaryLine label={t('suspendedDebtBalance')} value={formatCurrency(suspendedDrawerDebtBalance, language)} valueColor={colors.warning} rowDir={rowDir} />
        <SummaryLine label={t('availableDrawerBalance')} value={formatCurrency(availableDrawerBalance, language)} valueColor={colors.success} rowDir={rowDir} />
        <SummaryLine label={t('grossWalletBalance')} value={formatCurrency(balanceTotals.grossWallets, language)} rowDir={rowDir} />
        <SummaryLine label={t('instapayBalance')} value={formatCurrency(balanceTotals.grossInstaPay, language)} rowDir={rowDir} />
        <AppInput
          label={`${t('closingBalances')} - ${t('cashInDrawer')}`}
          value={closingCash}
          onChangeText={setClosingCash}
          keyboardType="decimal-pad"
        />
        {Number(closingCash) !== cashDrawerBalance ? (
          <AppInput
            label={t('overrideReason')}
            value={cashReason}
            onChangeText={setCashReason}
            requiredBadge
          />
        ) : null}
        <AppInput label={t('notes')} value={notes} onChangeText={setNotes} optionalBadge multiline />
      </AppCard>

      <AppCard tone="soft" style={styles.noteCard}>
        <AppText variant="caption" color={colors.textSecondary}>
          {t('carryForwardNote')}
        </AppText>
      </AppCard>

      {confirmingClose ? (
        <AppCard tone="soft" style={styles.confirmCard}>
          <AppText variant="caption" color={colors.textSecondary}>
            {t('closeDayCleanupConfirm')}
          </AppText>
          <View style={[styles.confirmActions, { flexDirection: rowDir }]}>
            <AppButton
              label={t('cancel')}
              variant="outline"
              onPress={() => setConfirmingClose(false)}
              disabled={isClosing}
            />
            <AppButton
              label={t('confirmCloseDay')}
              variant="danger"
              onPress={closeDay}
              loading={isClosing}
              disabled={isClosing}
            />
          </View>
          {isClosing ? (
            <AppText variant="caption" color={colors.textSecondary}>
              {t('closingDay')}
            </AppText>
          ) : null}
        </AppCard>
      ) : (
        <AppButton
          label={t('confirmCloseDay')}
          variant="danger"
          onPress={() => setConfirmingClose(true)}
          disabled={isClosing}
          fullWidth
          size="lg"
        />
      )}
    </ScreenContainer>
  );
}

function getCloseErrorMessage(error: unknown, t: (key: TranslationKey) => string): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('No active financial session') || message.includes('Financial session is not open')) {
    return t('closeDayAlreadyClosed');
  }
  if (message.includes('Company must have exactly one active financial session')) {
    return t('closeDaySessionConflict');
  }
  if (message.includes('Closing cash drawer balance cannot be below suspended debt')) {
    return t('drawerBalanceBelowSuspendedDebt');
  }
  if (message.includes('Cash reconciliation adjustment reason is required')) {
    return t('cashAdjustmentReasonRequired');
  }
  if (message.includes('Unauthorized to close financial session')) {
    return t('closeDayPermissionDenied');
  }
  return `${t('closeDayFailed')}\n${message}`;
}

function SummaryLine({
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
    <View style={[styles.line, { flexDirection: rowDir, borderBottomColor: colors.divider }]}>
      <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.lineLabel}>
        {label}
      </AppText>
      <AppText
        variant="body"
        weight="bold"
        numeric
        numberOfLines={1}
        color={valueColor ?? colors.textPrimary}
        style={styles.lineValue}
      >
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm, marginBottom: spacing.md },
  summaryError: { gap: spacing.sm },
  noteCard: { marginBottom: spacing.lg },
  confirmCard: { gap: spacing.sm, marginBottom: spacing.md },
  confirmActions: { gap: spacing.sm, justifyContent: 'flex-end' },
  line: {
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    gap: spacing.sm,
  },
  lineLabel: { flex: 1, minWidth: 0 },
  lineValue: { flexShrink: 1, maxWidth: '55%' },
});
