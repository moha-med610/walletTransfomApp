import React, { useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppText } from '../../components/ui/AppText';
import { useFinanceStore } from '../../store/useFinanceStore';
import { useEditPendingTransactionMutation } from '../../hooks/useFinancialQueries';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { AppCard } from '../../components/ui/AppCard';
import { radii, spacing } from '../../theme/tokens';
import { calculateCommission, roundMoney } from '../../domain/commission';
import { formatCurrency } from '../../utils/format';

type Props = NativeStackScreenProps<RootStackParamList, 'EditTransaction'>;

export function EditTransactionScreen({ navigation, route }: Props) {
  const { t, colors, language, rowDir } = useAppTheme();
  const tx = useFinanceStore((s) =>
    s.transactions.find((item) => item.id === route.params.transactionId)
  );
  const wallets = useFinanceStore((s) => s.wallets);
  const instapay = useFinanceStore((s) => s.instaPayAccounts);
  const commissionRules = useFinanceStore((s) => s.commissionRules);
  const canOverrideCommission = useFinanceStore((s) =>
    s.hasPermission('override_commission')
  );
  const mutation = useEditPendingTransactionMutation();
  const [amount, setAmount] = useState(tx?.amount ? String(tx.amount) : '');
  const [commissionOverride, setCommissionOverride] = useState(
    tx?.commissionOverridden ? String(tx.commission) : ''
  );
  const [customerName, setCustomerName] = useState(tx?.customerName ?? '');
  const [customerPhone, setCustomerPhone] = useState(tx?.customerPhone ?? '');
  const [notes, setNotes] = useState(tx?.notes ?? '');
  const [reason, setReason] = useState('');
  const [accountId, setAccountId] = useState(tx?.accountId ?? '');
  const calculatedCommission = useMemo(() => {
    if (!tx) return 0;
    const numericAmount = Number(amount);
    return calculateCommission(
      tx.transactionType,
      Number.isFinite(numericAmount) ? numericAmount : 0,
      commissionRules
    );
  }, [amount, commissionRules, tx]);

  const accounts = useMemo(
    () =>
      tx?.serviceType === 'wallet'
        ? wallets.filter((item) => item.isActive)
        : instapay.filter((item) => item.isActive),
    [tx, wallets, instapay]
  );

  if (!tx) {
    return (
      <ScreenContainer>
        <ScreenHeader title={t('editTransaction')} onBack={() => navigation.goBack()} />
        <AppText>{t('noData')}</AppText>
      </ScreenContainer>
    );
  }

  if (tx.status !== 'not_received_cash' || (tx.transactionType !== 'withdrawal' && tx.transactionType !== 'deposit')) {
    return (
      <ScreenContainer>
        <ScreenHeader title={t('editTransaction')} onBack={() => navigation.goBack()} />
        <AppCard>
          <AppText>{t('transactionEditUnavailable')}</AppText>
        </AppCard>
      </ScreenContainer>
    );
  }

  const handleSave = async () => {
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      Alert.alert(t('warning'), t('val_invalid_amount'));
      return;
    }
    if (!accountId) {
      Alert.alert(t('warning'), t('val_select_account'));
      return;
    }
    if (reason.trim().length < 2) {
      Alert.alert(t('warning'), t('val_required'));
      return;
    }
    let commission: number | null = null;
    if (canOverrideCommission && commissionOverride.trim()) {
      const numericCommission = Number(commissionOverride);
      if (!Number.isFinite(numericCommission) || numericCommission < 0) {
        Alert.alert(t('warning'), t('val_invalid_commission'));
        return;
      }
      commission = roundMoney(numericCommission);
    }
    try {
      await mutation.mutateAsync({
        transactionId: tx.id,
        accountId,
        customerName: customerName.trim() || null,
        customerPhone: customerPhone.trim() || null,
        amount: numericAmount,
        notes: notes.trim() || null,
        reason: reason.trim(),
        commission,
      });
      Alert.alert(t('success'), t('transactionUpdated'));
      navigation.goBack();
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : t('error'));
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader title={t('editTransaction')} onBack={() => navigation.goBack()} />
      <AppCard style={styles.formCard}>
        <AppInput
          label={t('amount')}
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
        />
        <View style={[styles.commissionSummary, { flexDirection: rowDir }]}>
          <AppText variant="body" color={colors.textSecondary}>
            {t('calculatedCommission')}
          </AppText>
          <AppText variant="body" weight="semiBold" color={colors.textPrimary}>
            {formatCurrency(calculatedCommission, language)}
          </AppText>
        </View>
        {canOverrideCommission ? (
          <AppInput
            label={t('commission')}
            value={commissionOverride}
            onChangeText={setCommissionOverride}
            keyboardType="decimal-pad"
            placeholder={formatCurrency(calculatedCommission, language)}
            helperText={t('commissionAutoHint')}
            optionalBadge
          />
        ) : null}
        <AppInput
          label={t('customerName')}
          value={customerName}
          onChangeText={setCustomerName}
        />
        <AppInput
          label={t('customerPhone')}
          value={customerPhone}
          onChangeText={setCustomerPhone}
          keyboardType="phone-pad"
        />
        <AppInput
          label={t('notes')}
          value={notes}
          onChangeText={setNotes}
          multiline
        />
        <AppText variant="caption" weight="semiBold" color={colors.textSecondary}>
          {t('selectAccount')}
        </AppText>
        <View style={[styles.accountGrid, { flexDirection: rowDir }]}>
          {accounts.map((account) => {
            const active = account.id === accountId;
            return (
              <Pressable
                key={account.id}
                onPress={() => setAccountId(account.id)}
                style={[
                  styles.accountOption,
                  {
                    backgroundColor: active ? colors.primarySoft : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <AppText variant="body" weight="semiBold" numberOfLines={1}>
                  {account.name}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        <AppInput
          label={t('reason')}
          value={reason}
          onChangeText={setReason}
          requiredBadge
        />
        <AppButton
          label={t('save')}
          onPress={handleSave}
          loading={mutation.isPending}
          fullWidth
        />
      </AppCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  formCard: { gap: spacing.md },
  commissionSummary: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  accountGrid: { gap: spacing.sm, flexWrap: 'wrap' },
  accountOption: {
    flexGrow: 1,
    minWidth: 140,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
  },
});
