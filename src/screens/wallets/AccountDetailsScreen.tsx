import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Edit3, Power, Receipt } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { workspaceMutationService } from '../../services/workspaceMutationService';
import { formatCurrency } from '../../utils/format';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppButton } from '../../components/ui/AppButton';
import { Badge } from '../../components/ui/Badge';
import { TransactionListItem } from '../../components/ui/TransactionListItem';
import { EmptyState } from '../../components/feedback/FeedbackComponents';
import { spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'AccountDetails'>;

export function AccountDetailsScreen({ navigation, route }: Props) {
  const { colors, t, language, rowDir } = useAppTheme();
  const { accountType, accountId } = route.params;
  const isWallet = accountType === 'wallet';

  const wallet = useFinanceStore((s) => s.wallets.find((w) => w.id === accountId));
  const insta = useFinanceStore((s) => s.instaPayAccounts.find((a) => a.id === accountId));
  const transactions = useFinanceStore((s) => s.transactions);
  const hasPermission = useFinanceStore((s) => s.hasPermission);
  const [updating, setUpdating] = useState(false);

  const account = isWallet ? wallet : insta;
  const accountTx = useMemo(
    () => transactions.filter((tx) => tx.accountId === accountId),
    [transactions, accountId]
  );

  if (!account) {
    return (
      <ScreenContainer>
        <ScreenHeader title={t('walletsTitle')} onBack={() => navigation.goBack()} />
        <AppText>{t('noData')}</AppText>
      </ScreenContainer>
    );
  }

  const toggleActive = async () => {
    if (updating) return;
    setUpdating(true);
    try {
      const result = await workspaceMutationService.setAccountActive(
        accountType,
        account.id,
        !account.isActive
      );
      if (!result.ok || result.warning) {
        Alert.alert(result.ok ? t('success') : t('error'), result.warning ?? result.error ?? t('error'));
      }
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    } finally {
      setUpdating(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title={account.name}
        subtitle={
          isWallet
            ? `${wallet?.provider} • ${wallet?.phoneNumber}`
            : `${insta?.ipaAddress} • ${insta?.bankName}`
        }
        onBack={() => navigation.goBack()}
      />

      <AppCard tone="primary" style={styles.hero}>
        <Badge
          label={account.isActive ? t('active') : t('inactive')}
          tone={account.isActive ? 'success' : 'neutral'}
        />
        <AppText variant="caption" color="rgba(255,255,255,0.85)" style={{ marginTop: spacing.xs }}>
          {t('grossWalletBalance')}
        </AppText>
        <AppText variant="hero" color="#FFFFFF" numeric>
          {formatCurrency(account.grossBalance, language)}
        </AppText>
        <AppText variant="micro" color="rgba(255,255,255,0.82)">
          {t('openingBalance')}: {formatCurrency(account.openingBalance, language)}
        </AppText>
      </AppCard>

      {hasPermission('manage_wallets') ? (
        <View style={[styles.actions, { flexDirection: rowDir }]}>
          <AppButton
            label={t('edit')}
            variant="outline"
            leftIcon={<Edit3 size={16} color={colors.textPrimary} />}
            onPress={() => navigation.navigate('AccountForm', { accountType, accountId: account.id })}
            style={styles.flex1}
          />
          <AppButton
            label={account.isActive ? t('deactivate') : t('activate')}
            variant={account.isActive ? 'danger' : 'secondary'}
            leftIcon={<Power size={16} color={account.isActive ? '#FFFFFF' : colors.primary} />}
            onPress={toggleActive}
            loading={updating}
            style={styles.flex1}
          />
        </View>
      ) : null}

      <AppText variant="titleMedium" weight="bold" style={styles.sectionTitle}>
        {t('accountHistory')} ({accountTx.length})
      </AppText>

      {accountTx.length === 0 ? (
        <EmptyState icon={<Receipt size={24} color={colors.textMuted} />} title={t('noData')} />
      ) : (
        <View style={styles.txList}>
          {accountTx.map((tx) => (
            <TransactionListItem
              key={tx.id}
              tx={tx}
              showDate
              onPress={() => navigation.navigate('TransactionDetails', { transactionId: tx.id })}
            />
          ))}
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  hero: { padding: spacing.xl, gap: 4 },
  actions: { marginTop: spacing.md, gap: spacing.md },
  sectionTitle: { marginTop: spacing.xl, marginBottom: spacing.sm },
  txList: { gap: spacing.sm },
  flex1: { flex: 1 },
});
