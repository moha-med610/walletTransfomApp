import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { useCloseSessionMutation } from '../../hooks/useSessionQueries';
import { formatCurrency } from '../../utils/format';
import { roundMoney } from '../../domain/commission';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { AppText } from '../../components/ui/AppText';
import { spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'CloseSession'>;

export function CloseSessionScreen({ navigation }: Props) {
  const { colors, t, language, rowDir } = useAppTheme();
  const activeSession = useFinanceStore((s) => s.getActiveSession());
  const allWallets = useFinanceStore((s) => s.wallets);
  const allInstaPay = useFinanceStore((s) => s.instaPayAccounts);
  const wallets = useMemo(() => allWallets.filter((w) => w.isActive), [allWallets]);
  const instaPay = useMemo(() => allInstaPay.filter((a) => a.isActive), [allInstaPay]);
  const transactions = useFinanceStore((s) => s.transactions);
  const cashDrawerBalance = useFinanceStore((s) => s.cashDrawerBalance);
  const closeSessionMutation = useCloseSessionMutation();

  const [closingCash, setClosingCash] = useState(String(cashDrawerBalance));
  const [cashReason, setCashReason] = useState('');
  const [notes, setNotes] = useState('');

  const summary = useMemo(() => {
    const activeTx = activeSession
      ? transactions.filter((tx) => tx.sessionId === activeSession.id && tx.status !== 'cancelled')
      : [];
    const totalTransfers = activeTx.filter((tx) => tx.transactionType === 'transfer').reduce((s, x) => s + x.amount, 0);
    const totalWithdrawals = activeTx.filter((tx) => tx.transactionType === 'withdrawal').reduce((s, x) => s + x.amount, 0);
    const totalDeposits = activeTx.filter((tx) => tx.transactionType === 'deposit').reduce((s, x) => s + x.amount, 0);
    const pendingCount = transactions.filter((tx) => tx.status === 'not_received_cash').length;
    const totalCommission = activeTx
      .filter((tx) => tx.status !== 'not_received_cash')
      .reduce((s, x) => s + x.commission, 0);

    return {
      totalTransfers: roundMoney(totalTransfers),
      totalWithdrawals: roundMoney(totalWithdrawals),
      totalDeposits: roundMoney(totalDeposits),
      pendingCount,
      totalCommission: roundMoney(totalCommission),
    };
  }, [activeSession, transactions]);

  if (!activeSession) {
    return (
      <ScreenContainer>
        <ScreenHeader title={t('closeFinancialDay')} onBack={() => navigation.goBack()} />
        <AppText>{t('noSessionErrorBody')}</AppText>
      </ScreenContainer>
    );
  }

  const handleClose = async () => {
    const res = await closeSessionMutation.mutateAsync({
      closingCashDrawer: Number(closingCash) || cashDrawerBalance,
      cashAdjustmentReason: cashReason.trim() || undefined,
      accountClosings: [
        ...wallets.map((w) => ({
          accountId: w.id,
          accountType: 'wallet' as const,
          closingBalance: w.currentBalance,
        })),
        ...instaPay.map((a) => ({
          accountId: a.id,
          accountType: 'instapay' as const,
          closingBalance: a.currentBalance,
        })),
      ],
      notes: notes.trim() || undefined,
    });

    if (res.ok) {
      Alert.alert(t('success'), res.warning ?? t('dayCloseSuccess'));
      navigation.goBack();
    } else {
      Alert.alert(t('error'), res.error ?? '');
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
        <SummaryLine label={t('totalTransfers')} value={formatCurrency(summary.totalTransfers, language)} rowDir={rowDir} />
        <SummaryLine label={t('totalWithdrawals')} value={formatCurrency(summary.totalWithdrawals, language)} rowDir={rowDir} />
        <SummaryLine label={t('totalDeposits')} value={formatCurrency(summary.totalDeposits, language)} rowDir={rowDir} />
        <SummaryLine label={t('pendingTransfers')} value={String(summary.pendingCount)} rowDir={rowDir} />
        <SummaryLine
          label={t('netCommissions')}
          value={formatCurrency(summary.totalCommission, language)}
          valueColor={colors.primary}
          rowDir={rowDir}
        />
      </AppCard>

      <AppCard style={styles.card}>
        <AppText variant="titleMedium" weight="bold">
          {t('closingBalances')}
        </AppText>
        <SummaryLine
          label={t('cashInDrawer')}
          value={formatCurrency(cashDrawerBalance, language)}
          rowDir={rowDir}
        />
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

      <AppButton
        label={t('confirmCloseDay')}
        variant="danger"
        onPress={handleClose}
        loading={closeSessionMutation.isPending}
        fullWidth
        size="lg"
      />
    </ScreenContainer>
  );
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
  noteCard: { marginBottom: spacing.lg },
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
