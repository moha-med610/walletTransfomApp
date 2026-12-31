import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AlertCircle, CheckCircle2, Phone, Smartphone, User, Zap } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { createTransactionSchema } from '../../domain/validation';
import { calculateCommission, computeTransactionSummary } from '../../domain/commission';
import { ServiceType, TransactionType } from '../../domain/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { useCreateTransactionMutation } from '../../hooks/useFinancialQueries';
import { formatCurrency } from '../../utils/format';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { ConfirmModal } from '../../components/feedback/FeedbackComponents';
import { radii, spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateTransaction'>;

interface FormValues {
  serviceType: ServiceType;
  transactionType: TransactionType;
  accountId: string;
  customerName?: string;
  customerPhone?: string;
  amount: string;
  transactionStatus: 'received_cash' | 'not_received_cash';
  overrideReason?: string;
  notes?: string;
}

export function CreateTransactionScreen({ navigation, route }: Props) {
  const { colors, t, language, rowDir } = useAppTheme();
  const activeSession = useFinanceStore((s) => s.getActiveSession());
  const wallets = useFinanceStore((s) => s.wallets);
  const instaPayAccounts = useFinanceStore((s) => s.instaPayAccounts);
  const commissionRules = useFinanceStore((s) => s.commissionRules);
  const availableDrawerBalance = useFinanceStore((s) => s.availableDrawerBalance);
  const suspendedDrawerDebtBalance = useFinanceStore((s) => s.suspendedDrawerDebtBalance);
  const createTxMutation = useCreateTransactionMutation();
  const hasPermission = useFinanceStore((s) => s.hasPermission);

  const canOverride = hasPermission('override_commission');
  const defaultType = route.params?.defaultType ?? 'withdrawal';
  const defaultService = route.params?.defaultService ?? 'wallet';

  const activeWallets = useMemo(() => wallets.filter((w) => w.isActive), [wallets]);
  const activeInsta = useMemo(() => instaPayAccounts.filter((a) => a.isActive), [instaPayAccounts]);

  const [overrideEnabled, setOverrideEnabled] = useState(false);
  const [overrideValue, setOverrideValue] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingSubmitData, setPendingSubmitData] = useState<FormValues | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(createTransactionSchema),
    defaultValues: {
      serviceType: defaultService,
      transactionType: defaultType,
      accountId:
        defaultService === 'wallet'
          ? activeWallets[0]?.id ?? ''
          : activeInsta[0]?.id ?? '',
      customerName: '',
      customerPhone: '',
      amount: '',
      transactionStatus: 'received_cash',
      overrideReason: '',
      notes: '',
    },
  });

  const serviceType = watch('serviceType');
  const transactionType = watch('transactionType');
  const amountStr = watch('amount');
  const selectedAccountId = watch('accountId');
  const transactionStatus = watch('transactionStatus');

  const accountOptions = serviceType === 'wallet' ? activeWallets : activeInsta;
  const selectedAccount = accountOptions.find((account) => account.id === selectedAccountId);

  useEffect(() => {
    if (!accountOptions.some((a) => a.id === selectedAccountId)) {
      setValue('accountId', accountOptions[0]?.id ?? '');
    }
  }, [serviceType, accountOptions, selectedAccountId, setValue]);

  const numericAmount = Number(amountStr) || 0;
  const autoCommission = useMemo(
    () => calculateCommission(transactionType, numericAmount, commissionRules),
    [transactionType, numericAmount, commissionRules]
  );

  const finalCommission =
    overrideEnabled && overrideValue.trim() !== '' && !Number.isNaN(Number(overrideValue))
      ? Math.max(0, Number(overrideValue))
      : autoCommission;

  const summary = useMemo(
    () => computeTransactionSummary(transactionType, numericAmount, finalCommission),
    [transactionType, numericAmount, finalCommission]
  );

  const onValidated = (data: FormValues) => {
    if (!activeSession) {
      Alert.alert(t('noSessionErrorTitle'), t('noSessionErrorBody'));
      return;
    }
    if (overrideEnabled && (!data.overrideReason || data.overrideReason.trim().length < 2)) {
      Alert.alert(t('warning'), t('overrideReasonPlaceholder'));
      return;
    }
    if (
      data.transactionType === 'deposit' &&
      selectedAccount &&
      Number(data.amount) > selectedAccount.grossBalance
    ) {
      Alert.alert(t('error'), t('insufficientAvailableBalance'));
      return;
    }
    if (
      data.transactionType === 'withdrawal' &&
      data.transactionStatus === 'not_received_cash' &&
      Number(data.amount) > availableDrawerBalance
    ) {
      Alert.alert(t('error'), t('insufficientAvailableDrawerBalance'));
      return;
    }
    if (
      data.transactionType === 'withdrawal' &&
      data.transactionStatus === 'received_cash' &&
      summary.netAmount > availableDrawerBalance
    ) {
      Alert.alert(t('error'), t('insufficientAvailableDrawerBalance'));
      return;
    }
    setPendingSubmitData(data);
    setConfirmOpen(true);
  };

  const handleConfirmCreate = async () => {
    if (!pendingSubmitData || submitting) return;
    setSubmitting(true);

    try {
      const status = pendingSubmitData.transactionStatus;
      const res = await createTxMutation.mutateAsync({
        serviceType: pendingSubmitData.serviceType,
        transactionType: pendingSubmitData.transactionType,
        accountId: pendingSubmitData.accountId,
        customerName: pendingSubmitData.customerName?.trim() || null,
        customerPhone: pendingSubmitData.customerPhone?.trim() || null,
        amount: Number(pendingSubmitData.amount),
        calculatedCommission: autoCommission,
        commission: finalCommission,
        commissionOverridden: overrideEnabled && finalCommission !== autoCommission,
        commissionOverrideReason: overrideEnabled ? pendingSubmitData.overrideReason ?? null : null,
        status,
        notes: pendingSubmitData.notes?.trim() || null,
      });

      if (res.ok) {
        setConfirmOpen(false);
        navigation.goBack();
        if (res.warning) {
          Alert.alert(t('success'), res.warning);
        }
      } else {
        Alert.alert(t('error'), res.error ?? t('noSessionErrorBody'));
      }
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  const footer = (
    <View style={[styles.footer, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
      <View style={styles.footerInner}>
        <View style={[styles.summaryRow, { flexDirection: rowDir }]}>
          <AppText variant="caption" color={colors.textSecondary}>
            {t('amount')}
          </AppText>
          <AppText variant="body" weight="semiBold" numeric>
            {formatCurrency(summary.amount, language)}
          </AppText>
        </View>
        <View style={[styles.summaryRow, { flexDirection: rowDir }]}>
          <AppText variant="caption" color={colors.textSecondary}>
            {t('commission')} {overrideEnabled ? `(${t('overrideCommission')})` : ''}
          </AppText>
          <AppText variant="body" weight="semiBold" color={colors.primary} numeric>
            {summary.commission === 0 ? t('free') : formatCurrency(summary.commission, language)}
          </AppText>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.divider }]} />
        <View style={[styles.summaryRow, { flexDirection: rowDir }]}>
          <AppText variant="body" weight="bold">
            {summary.isCashOut ? t('cashToPayOut') : t('totalToCollect')}
          </AppText>
          <AppText variant="titleMedium" weight="bold" color={colors.primary} numeric>
            {formatCurrency(summary.netAmount, language)}
          </AppText>
        </View>
        <AppButton
          label={t('confirmTransaction')}
          onPress={handleSubmit(onValidated)}
          disabled={!activeSession || submitting}
          loading={submitting}
          fullWidth
          size="lg"
          style={styles.confirmBtn}
        />
      </View>
    </View>
  );

  return (
    <ScreenContainer footer={footer}>
      <ScreenHeader title={t('newTransaction')} onBack={() => navigation.goBack()} />

      {!activeSession ? (
        <AppCard tone="warning" style={styles.warnCard}>
          <View style={[styles.warnRow, { flexDirection: rowDir }]}>
            <AlertCircle size={20} color={colors.warning} />
            <AppText variant="body" weight="semiBold" style={styles.flex1}>
              {t('noSessionErrorBody')}
            </AppText>
            <AppButton
              label={t('openDayNow')}
              size="sm"
              onPress={() => navigation.navigate('OpenSession')}
            />
          </View>
        </AppCard>
      ) : null}

      <View style={styles.form}>
        {/* Service Selector */}
        <View style={styles.fieldBlock}>
          <AppText variant="caption" weight="semiBold" color={colors.textSecondary}>
            {t('selectService')}
          </AppText>
          <SegmentedControl
            value={serviceType}
            onChange={(v) => setValue('serviceType', v)}
            options={[
              { value: 'wallet', label: t('wallet') },
              { value: 'instapay', label: t('instapay') },
            ]}
          />
        </View>

        {/* Transaction Type Selector */}
        <View style={styles.fieldBlock}>
          <AppText variant="caption" weight="semiBold" color={colors.textSecondary}>
            {t('selectType')}
          </AppText>
          <SegmentedControl
            value={transactionType}
            onChange={(v) => setValue('transactionType', v)}
            options={[
              { value: 'withdrawal', label: t('withdrawal') },
              { value: 'deposit', label: t('deposit') },
            ]}
          />
        </View>

        {/* Account Selector */}
        <View style={styles.fieldBlock}>
          <AppText variant="caption" weight="semiBold" color={colors.textSecondary}>
            {t('selectAccount')}
          </AppText>
          <View style={styles.accountGrid}>
            {accountOptions.map((acc) => {
              const selected = acc.id === selectedAccountId;
              const Icon = serviceType === 'instapay' ? Zap : Smartphone;
              return (
                <Pressable
                  key={acc.id}
                  onPress={() => setValue('accountId', acc.id)}
                  style={[
                    styles.accountOption,
                    {
                      backgroundColor: selected ? colors.primarySoft : colors.surface,
                      borderColor: selected ? colors.primary : colors.border,
                      flexDirection: rowDir,
                    },
                  ]}
                >
                  <Icon size={18} color={selected ? colors.primary : colors.textMuted} />
                  <View style={styles.flex1}>
                    <AppText variant="body" weight="semiBold" numberOfLines={1}>
                      {acc.name}
                    </AppText>
                    <AppText variant="caption" color={colors.textSecondary} numeric>
                      {t('grossWalletBalance')}: {formatCurrency(acc.grossBalance, language)}
                    </AppText>
                  </View>
                  {selected ? <CheckCircle2 size={18} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
          </View>
          <AppText variant="caption" color={colors.textSecondary} numeric>
            {t('availableDrawerBalance')}: {formatCurrency(availableDrawerBalance, language)} · {t('suspendedDebtBalance')}: {formatCurrency(suspendedDrawerDebtBalance, language)}
          </AppText>
        </View>

        {/* Amount */}
        <Controller
          control={control}
          name="amount"
          render={({ field: { onChange, value } }) => (
            <AppInput
              label={`${t('amount')} (${t('currency')})`}
              value={value}
              onChangeText={onChange}
              keyboardType="decimal-pad"
              placeholder="0.00"
              error={errors.amount ? t(`val_${errors.amount.message}` as any) : undefined}
            />
          )}
        />

        {/* Customer name is required for pending transactions. */}
        <AppCard style={styles.customerCard}>
          <AppText variant="caption" weight="bold" color={colors.textSecondary}>
            {transactionStatus === 'not_received_cash' ? t('customerNameRequiredForPending') : t('optionalForType')}
          </AppText>

          <Controller
            control={control}
            name="customerName"
            render={({ field: { onChange, value } }) => (
              <AppInput
                label={t('customerName')}
                value={value}
                onChangeText={onChange}
                requiredBadge={transactionStatus === 'not_received_cash'}
                optionalBadge={transactionStatus !== 'not_received_cash'}
                leftIcon={<User size={18} color={colors.textMuted} />}
                error={errors.customerName ? t(`val_${errors.customerName.message}` as any) : undefined}
              />
            )}
          />

          <Controller
            control={control}
            name="customerPhone"
            render={({ field: { onChange, value } }) => (
              <AppInput
                label={t('customerPhone')}
                value={value}
                onChangeText={onChange}
                keyboardType="phone-pad"
                placeholder="010xxxxxxxx"
                optionalBadge
                leftIcon={<Phone size={18} color={colors.textMuted} />}
                error={errors.customerPhone ? t(`val_${errors.customerPhone.message}` as any) : undefined}
              />
            )}
          />
        </AppCard>

        <View>
          <View style={styles.fieldBlock}>
            <AppText variant="caption" weight="semiBold" color={colors.textSecondary}>
              {t('status')}
            </AppText>
            <SegmentedControl
              value={transactionStatus}
              onChange={(v) => setValue('transactionStatus', v)}
              options={[
                { value: 'received_cash', label: t('received_cash') },
                { value: 'not_received_cash', label:
                  transactionType === 'withdrawal'
                    ? t('debtStatusNotReceived')
                    : t('creditStatusNotReceived')
                },
              ]}
            />
          </View>
        </View>

        {/* Commission Card & Override */}
        <AppCard>
          <View style={[styles.summaryRow, { flexDirection: rowDir }]}>
            <AppText variant="body" weight="medium">
              {t('calculatedCommission')}
            </AppText>
            <AppText variant="titleMedium" weight="bold" color={colors.primary} numeric>
              {autoCommission === 0 ? t('free') : formatCurrency(autoCommission, language)}
            </AppText>
          </View>

          {canOverride ? (
            <>
              <View style={[styles.overrideToggle, { flexDirection: rowDir, borderTopColor: colors.divider }]}>
                <AppText variant="caption" weight="semiBold">
                  {t('overrideCommission')}
                </AppText>
                <Switch
                  value={overrideEnabled}
                  onValueChange={(v) => {
                    setOverrideEnabled(v);
                    if (v) setOverrideValue(String(autoCommission));
                  }}
                  trackColor={{ true: colors.primary, false: colors.border }}
                />
              </View>
              {overrideEnabled ? (
                <View style={styles.overrideFields}>
                  <AppInput
                    label={`${t('commission')} (${t('currency')})`}
                    value={overrideValue}
                    onChangeText={setOverrideValue}
                    keyboardType="decimal-pad"
                  />
                  <Controller
                    control={control}
                    name="overrideReason"
                    render={({ field: { onChange, value } }) => (
                      <AppInput
                        label={t('overrideReason')}
                        value={value}
                        onChangeText={onChange}
                        requiredBadge
                        placeholder={t('overrideReasonPlaceholder')}
                      />
                    )}
                  />
                </View>
              ) : null}
            </>
          ) : null}
        </AppCard>

        {/* Notes */}
        <Controller
          control={control}
          name="notes"
          render={({ field: { onChange, value } }) => (
            <AppInput
              label={t('notes')}
              value={value}
              onChangeText={onChange}
              optionalBadge
              multiline
              numberOfLines={2}
            />
          )}
        />
      </View>

      <ConfirmModal
        visible={confirmOpen}
        title={t('transactionSummary')}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onConfirm={handleConfirmCreate}
        onCancel={() => setConfirmOpen(false)}
      >
        <View style={styles.modalSummary}>
          <View style={[styles.summaryRow, { flexDirection: rowDir }]}>
            <AppText variant="body" color={colors.textSecondary}>{t('transactionType')}</AppText>
            <AppText variant="body" weight="bold">{t(transactionType)} • {t(serviceType)}</AppText>
          </View>
          <View style={[styles.summaryRow, { flexDirection: rowDir }]}>
            <AppText variant="body" color={colors.textSecondary}>{t('amount')}</AppText>
            <AppText variant="body" weight="bold" numeric>{formatCurrency(summary.amount, language)}</AppText>
          </View>
          <View style={[styles.summaryRow, { flexDirection: rowDir }]}>
            <AppText variant="body" color={colors.textSecondary}>{t('commission')}</AppText>
            <AppText variant="body" weight="bold" color={colors.primary} numeric>{formatCurrency(summary.commission, language)}</AppText>
          </View>
          <View style={[styles.summaryRow, { flexDirection: rowDir }]}>
            <AppText variant="body" weight="bold">{summary.isCashOut ? t('cashToPayOut') : t('totalToCollect')}</AppText>
            <AppText variant="titleMedium" weight="bold" color={colors.primary} numeric>{formatCurrency(summary.netAmount, language)}</AppText>
          </View>
        </View>
      </ConfirmModal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  warnCard: { marginBottom: spacing.md },
  warnRow: { alignItems: 'center', gap: spacing.sm },
  form: { gap: spacing.lg },
  fieldBlock: { gap: spacing.sm },
  accountGrid: { gap: spacing.sm },
  accountOption: {
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
    alignItems: 'center',
    gap: spacing.md,
  },
  customerCard: { gap: spacing.md },
  overrideToggle: {
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
  },
  overrideFields: { gap: spacing.md, marginTop: spacing.md },
  footer: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
  footerInner: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    gap: 6,
  },
  summaryRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  divider: {
    height: 1,
    marginVertical: 4,
  },
  confirmBtn: {
    marginTop: spacing.sm,
  },
  modalSummary: {
    gap: spacing.sm,
  },
  flex1: { flex: 1 },
});
