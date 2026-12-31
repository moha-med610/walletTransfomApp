import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { useOpenSessionMutation } from '../../hooks/useSessionQueries';
import { formatCurrency, getTodayCairoISO } from '../../utils/format';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { AppText } from '../../components/ui/AppText';
import { spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'OpenSession'>;

export function OpenSessionScreen({ navigation }: Props) {
  const { colors, t, language } = useAppTheme();
  const allWallets = useFinanceStore((s) => s.wallets);
  const allInstaPay = useFinanceStore((s) => s.instaPayAccounts);
  const wallets = useMemo(() => allWallets.filter((w) => w.isActive), [allWallets]);
  const instaPay = useMemo(() => allInstaPay.filter((a) => a.isActive), [allInstaPay]);
  const cashDrawerBalance = useFinanceStore((s) => s.cashDrawerBalance);
  const suspendedDrawerDebtBalance = useFinanceStore((s) => s.suspendedDrawerDebtBalance);
  const openSessionMutation = useOpenSessionMutation();

  const [openingCash, setOpeningCash] = useState(String(cashDrawerBalance));
  const [accountBalances, setAccountBalances] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    wallets.forEach((w) => {
      map[w.id] = String(w.grossBalance);
    });
    instaPay.forEach((a) => {
      map[a.id] = String(a.grossBalance);
    });
    return map;
  });
  const [notes, setNotes] = useState('');

  const handleOpen = async () => {
    const openingCashDrawer = Number(openingCash) || 0;
    if (openingCashDrawer < suspendedDrawerDebtBalance) {
      Alert.alert(t('error'), t('drawerBalanceBelowSuspendedDebt'));
      return;
    }
    const res = await openSessionMutation.mutateAsync({
      openingCashDrawer,
      accountOpenings: [
        ...wallets.map((w) => ({
          accountId: w.id,
          accountType: 'wallet' as const,
          openingBalance: Number(accountBalances[w.id]) || 0,
        })),
        ...instaPay.map((a) => ({
          accountId: a.id,
          accountType: 'instapay' as const,
          openingBalance: Number(accountBalances[a.id]) || 0,
        })),
      ],
      notes: notes.trim() || undefined,
    });

    if (res.ok) {
      Alert.alert(t('success'), res.warning ?? t('dayOpenSuccess'));
      navigation.goBack();
    } else {
      Alert.alert(t('warning'), res.error ?? '');
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t('openFinancialDay')}
        subtitle={getTodayCairoISO()}
        onBack={() => navigation.goBack()}
      />

      <AppCard tone="soft" style={styles.noteCard}>
        <AppText variant="caption" color={colors.textSecondary}>
          {t('carryForwardNote')}
        </AppText>
      </AppCard>

      <View style={styles.form}>
        <AppCard style={styles.card}>
          <AppText variant="titleMedium" weight="bold">
            {t('cashInDrawer')}
          </AppText>
          <AppInput
            label={`${t('openingBalance')} (${t('currency')})`}
            value={openingCash}
            onChangeText={setOpeningCash}
            keyboardType="decimal-pad"
          />
          <AppText variant="micro" color={colors.warning}>
            {t('suspendedDebtBalance')}: {formatCurrency(suspendedDrawerDebtBalance, language)} · {t('availableDrawerBalance')}: {formatCurrency(Math.max(0, (Number(openingCash) || 0) - suspendedDrawerDebtBalance), language)}
          </AppText>
        </AppCard>

        <AppCard style={styles.card}>
          <AppText variant="titleMedium" weight="bold">
            {t('walletsTab')}
          </AppText>
          {wallets.map((w) => (
            <View key={w.id} style={styles.accountField}>
              <AppInput
                label={`${w.name} (${w.provider})`}
                value={accountBalances[w.id] ?? '0'}
                onChangeText={(v) => setAccountBalances((prev) => ({ ...prev, [w.id]: v }))}
                keyboardType="decimal-pad"
              />
            </View>
          ))}
        </AppCard>

        <AppCard style={styles.card}>
          <AppText variant="titleMedium" weight="bold">
            {t('instapayTab')}
          </AppText>
          {instaPay.map((a) => (
            <View key={a.id} style={styles.accountField}>
              <AppInput
                label={a.name}
                value={accountBalances[a.id] ?? '0'}
                onChangeText={(v) => setAccountBalances((prev) => ({ ...prev, [a.id]: v }))}
                keyboardType="decimal-pad"
              />
            </View>
          ))}
        </AppCard>

        <AppInput label={t('notes')} value={notes} onChangeText={setNotes} optionalBadge multiline />
        <AppButton
          label={t('confirmOpenDay')}
          onPress={handleOpen}
          loading={openSessionMutation.isPending}
          fullWidth
          size="lg"
        />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  noteCard: { marginBottom: spacing.md },
  form: { gap: spacing.md },
  card: { gap: spacing.md },
  accountField: { gap: spacing.xs },
});
