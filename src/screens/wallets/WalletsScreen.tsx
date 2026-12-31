import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Plus, Smartphone, Zap } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { formatCurrency } from '../../utils/format';
import { roundMoney } from '../../domain/commission';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppButton } from '../../components/ui/AppButton';
import { Badge } from '../../components/ui/Badge';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { radii, spacing } from '../../theme/tokens';

export function WalletsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors, t, language, rowDir } = useAppTheme();
  const wallets = useFinanceStore((s) => s.wallets);
  const instaPayAccounts = useFinanceStore((s) => s.instaPayAccounts);
  const grossDrawerBalance = useFinanceStore((s) => s.cashDrawerBalance);
  const suspendedDrawerDebtBalance = useFinanceStore((s) => s.suspendedDrawerDebtBalance);
  const availableDrawerBalance = useFinanceStore((s) => s.availableDrawerBalance);
  const hasPermission = useFinanceStore((s) => s.hasPermission);

  const [segment, setSegment] = useState<'wallet' | 'instapay'>('wallet');
  const canManage = hasPermission('manage_wallets');

  const totalWallets = roundMoney(
    wallets.filter((w) => w.isActive).reduce((s, w) => s + w.grossBalance, 0)
  );
  const totalInsta = roundMoney(
    instaPayAccounts.filter((a) => a.isActive).reduce((s, a) => s + a.grossBalance, 0)
  );
  return (
    <ScreenContainer>
      <ScreenHeader
        title={t('walletsTitle')}
        rightAction={
          canManage ? (
            <AppButton
              label={t('add')}
              size="sm"
              leftIcon={<Plus size={16} color="#FFFFFF" />}
              onPress={() =>
                navigation.navigate('AccountForm', { accountType: segment })
              }
            />
          ) : undefined
        }
      />

      <AppCard style={styles.totalCard}>
        <AppText variant="caption" color={colors.textSecondary}>
          {t('grossDrawerBalance')}
        </AppText>
        <AppText variant="titleLarge" weight="bold" numeric>
          {formatCurrency(grossDrawerBalance, language)}
        </AppText>
        <AppText variant="caption" color={colors.success} numeric>
          {t('availableDrawerBalance')}: {formatCurrency(availableDrawerBalance, language)}
        </AppText>
        <AppText variant="caption" color={colors.warning} numeric>
          {t('suspendedDebtBalance')}: {formatCurrency(suspendedDrawerDebtBalance, language)}
        </AppText>
      </AppCard>

      <AppCard tone="primary" style={styles.totalCard}>
        <AppText variant="caption" color="rgba(255,255,255,0.85)">
          {segment === 'wallet' ? t('grossWalletBalance') : t('instapayBalance')}
        </AppText>
        <AppText variant="hero" color="#FFFFFF" numeric>
          {formatCurrency(segment === 'wallet' ? totalWallets : totalInsta, language)}
        </AppText>
        <AppText variant="micro" color="rgba(255,255,255,0.8)">
          {segment === 'wallet'
            ? `${wallets.filter((w) => w.isActive).length} ${t('totalWalletsCount')}`
            : `${instaPayAccounts.filter((a) => a.isActive).length} ${t('active')}`}
        </AppText>
      </AppCard>

      <View style={styles.segGap}>
        <SegmentedControl
          value={segment}
          onChange={setSegment}
          options={[
            { value: 'wallet', label: t('walletsTab') },
            { value: 'instapay', label: t('instapayTab') },
          ]}
        />
      </View>

      <View style={styles.list}>
        {segment === 'wallet'
          ? wallets.map((w) => (
              <Pressable
                key={w.id}
                onPress={() =>
                  navigation.navigate('AccountDetails', {
                    accountType: 'wallet',
                    accountId: w.id,
                  })
                }
              >
                <AppCard style={{ opacity: w.isActive ? 1 : 0.65 }}>
                  <View style={[styles.row, { flexDirection: rowDir }]}>
                    <View style={[styles.iconBox, { backgroundColor: colors.primarySoft }]}>
                      <Smartphone size={20} color={colors.primary} />
                    </View>
                    <View style={styles.flex1}>
                      <View style={[styles.titleLine, { flexDirection: rowDir }]}>
                        <AppText variant="bodyLarge" weight="bold" numberOfLines={1} style={styles.flex1}>
                          {w.name}
                        </AppText>
                        <Badge
                          label={w.isActive ? t('active') : t('inactive')}
                          tone={w.isActive ? 'success' : 'neutral'}
                        />
                      </View>
                      <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
                        {w.provider} • {w.phoneNumber}
                      </AppText>
                      <AppText
                        variant="titleMedium"
                        weight="bold"
                        color={colors.primary}
                        numeric
                        numberOfLines={1}
                        style={styles.bal}
                      >
                        {formatCurrency(w.grossBalance, language)}
                      </AppText>
                    </View>
                  </View>
                </AppCard>
              </Pressable>
            ))
          : instaPayAccounts.map((a) => (
              <Pressable
                key={a.id}
                onPress={() =>
                  navigation.navigate('AccountDetails', {
                    accountType: 'instapay',
                    accountId: a.id,
                  })
                }
              >
                <AppCard style={{ opacity: a.isActive ? 1 : 0.65 }}>
                  <View style={[styles.row, { flexDirection: rowDir }]}>
                    <View style={[styles.iconBox, { backgroundColor: colors.infoSoft }]}>
                      <Zap size={20} color={colors.info} />
                    </View>
                    <View style={styles.flex1}>
                      <View style={[styles.titleLine, { flexDirection: rowDir }]}>
                        <AppText variant="bodyLarge" weight="bold" numberOfLines={1} style={styles.flex1}>
                          {a.name}
                        </AppText>
                        <Badge
                          label={a.isActive ? t('active') : t('inactive')}
                          tone={a.isActive ? 'success' : 'neutral'}
                        />
                      </View>
                      <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
                        {a.ipaAddress} • {a.bankName}
                      </AppText>
                      <AppText
                        variant="titleMedium"
                        weight="bold"
                        color={colors.primary}
                        numeric
                        numberOfLines={1}
                        style={styles.bal}
                      >
                        {formatCurrency(a.grossBalance, language)}
                      </AppText>
                    </View>
                  </View>
                </AppCard>
              </Pressable>
            ))}
      </View>

      <AppText variant="caption" color={colors.textMuted} align="center" style={styles.note}>
        {t('accountArchivedNote')}
      </AppText>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  totalCard: { padding: spacing.xl, gap: 4, marginBottom: spacing.md },
  segGap: { marginVertical: spacing.lg },
  list: { gap: spacing.md },
  row: { gap: spacing.md, alignItems: 'center' },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleLine: { alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  bal: { marginTop: spacing.xs },
  note: { marginTop: spacing.xl },
  flex1: { flex: 1, minWidth: 0 },
});
