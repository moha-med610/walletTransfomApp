import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Animated, { FadeInDown } from 'react-native-reanimated';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Bell,
  CalendarCheck2,
  Smartphone,
  Wallet,
} from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { useResponsive } from '../../utils/responsive';
import { formatCurrency, getGreetingKey, getInitials, maskPhone } from '../../utils/format';
import { roundMoney } from '../../domain/commission';
import { ScreenContainer, SectionHeader } from '../../components/layout/ScreenContainer';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppButton } from '../../components/ui/AppButton';
import { Badge } from '../../components/ui/Badge';
import { TransactionListItem } from '../../components/ui/TransactionListItem';
import { radii, spacing } from '../../theme/tokens';
import {
  useFinancialReportSummaryQuery,
  useOutstandingSummaryQuery,
} from '../../hooks/useFinancialQueries';
import { SkeletonBlock } from '../../components/feedback/FeedbackComponents';

export function HomeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors, t, language, isRTL, rowDir } = useAppTheme();
  const { isTablet } = useResponsive();

  const currentUser = useFinanceStore((s) => s.getCurrentUser());
  const company = useFinanceStore((s) => s.company);
  const wallets = useFinanceStore((s) => s.wallets);
  const instaPayAccounts = useFinanceStore((s) => s.instaPayAccounts);
  const transactions = useFinanceStore((s) => s.transactions);
  const cashDrawerBalance = useFinanceStore((s) => s.cashDrawerBalance);
  const suspendedDrawerDebtBalance = useFinanceStore((s) => s.suspendedDrawerDebtBalance);
  const availableDrawerBalance = useFinanceStore((s) => s.availableDrawerBalance);
  const activeSession = useFinanceStore((s) => s.getActiveSession());
  const notifications = useFinanceStore((s) => s.notifications);
  const hasPermission = useFinanceStore((s) => s.hasPermission);
  const outstandingSummary = useOutstandingSummaryQuery(
    company.id,
    hasPermission('view_balances')
  );
  const financialSummary = useFinancialReportSummaryQuery({
    sessionId: activeSession?.id ?? null,
    serviceType: null,
    allSessions: false,
    enabled: hasPermission('view_balances') || hasPermission('view_reports'),
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const firstName = currentUser.fullName.split(' ')[0];

  const stats = useMemo(() => {
    const activeWallets = wallets.filter((w) => w.isActive);
    const totalWallets = roundMoney(activeWallets.reduce((sum, w) => sum + w.grossBalance, 0));
    const totalInstaPay = roundMoney(
      instaPayAccounts.filter((a) => a.isActive).reduce((sum, a) => sum + a.grossBalance, 0)
    );
    return {
      totalWallets,
      totalInstaPay,
      netCommission: financialSummary.data?.totalCommissions,
      incoming: financialSummary.data?.cashIn,
      outgoing: financialSummary.data?.cashOut,
    };
  }, [wallets, instaPayAccounts, financialSummary.data]);

  const activeWalletsList = useMemo(() => wallets.filter((w) => w.isActive).slice(0, 4), [wallets]);
  const recentFive = useMemo(
    () => transactions
      .filter((tx) => tx.transactionType === 'withdrawal' || tx.transactionType === 'deposit')
      .slice(0, 5),
    [transactions]
  );

  // Arabic RTL: Cash in Drawer on RIGHT, Total Wallets on LEFT
  // English LTR: Cash in Drawer on LEFT, Total Wallets on RIGHT
  // Because `rowDir` automatically uses `row-reverse` for Arabic and `row` for English,
  // putting Cash in Drawer first ensures it is on the RIGHT in Arabic and LEFT in English!
  const overviewPair = (
    <View style={[styles.twoColRow, { flexDirection: rowDir }]}>
      <AppCard style={styles.flex1}>
        <View style={[styles.statHeader, { flexDirection: rowDir }]}>
          <View style={[styles.miniIcon, { backgroundColor: colors.primarySoft }]}>
            <Banknote size={16} color={colors.primary} />
          </View>
          <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.flex1}>
            {t('grossDrawerBalance')}
          </AppText>
        </View>
        <AppText variant="titleMedium" weight="bold" numeric numberOfLines={1} style={styles.statValue}>
          {formatCurrency(cashDrawerBalance, language)}
        </AppText>
      </AppCard>

      <AppCard style={styles.flex1}>
        <View style={[styles.statHeader, { flexDirection: rowDir }]}>
          <View style={[styles.miniIcon, { backgroundColor: colors.infoSoft }]}>
            <Wallet size={16} color={colors.info} />
          </View>
          <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.flex1}>
            {t('totalWalletBalances')}
          </AppText>
        </View>
        <AppText variant="titleMedium" weight="bold" numeric numberOfLines={1} style={styles.statValue}>
          {formatCurrency(stats.totalWallets, language)}
        </AppText>
      </AppCard>
    </View>
  );

  return (
    <ScreenContainer>
      {/* Header */}
      <View style={[styles.header, { flexDirection: rowDir }]}>
        <View style={[styles.profileGroup, { flexDirection: rowDir }]}>
          <Pressable
            onPress={() => navigation.navigate('MainTabs', { screen: 'SettingsTab' } as any)}
            style={[styles.avatar, { backgroundColor: colors.primarySoft, borderColor: colors.border }]}
          >
            <AppText variant="body" weight="bold" color={colors.primary} align="center">
              {getInitials(currentUser.fullName)}
            </AppText>
          </Pressable>
          <View style={styles.greetingWrap}>
            <AppText variant="caption" color={colors.textSecondary}>
              {company.name}
            </AppText>
            <AppText variant="titleMedium" weight="bold" numberOfLines={1}>
              {t(getGreetingKey())}، {firstName}
            </AppText>
          </View>
        </View>

        <Pressable
          onPress={() => navigation.navigate('Notifications')}
          style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Bell size={20} color={colors.textPrimary} />
          {unreadCount > 0 ? (
            <View style={[styles.notifDot, { backgroundColor: colors.danger }]} />
          ) : null}
        </Pressable>
      </View>

      {/* Active Financial Session Banner */}
      <Pressable onPress={() => navigation.navigate('FinancialSession')}>
        <AppCard
          tone={activeSession ? 'soft' : 'warning'}
          style={styles.sessionBanner}
        >
          <View style={[styles.sessionRow, { flexDirection: rowDir }]}>
            {activeSession ? (
              <CalendarCheck2 size={20} color={colors.primary} />
            ) : (
              <AlertCircle size={20} color={colors.warning} />
            )}
            <View style={styles.flex1}>
              <AppText
                variant="caption"
                weight="bold"
                color={activeSession ? colors.primary : colors.textPrimary}
              >
                {activeSession ? t('sessionOpenBanner') : t('sessionClosedBanner')}
              </AppText>
              {activeSession ? (
                <AppText variant="micro" color={colors.textSecondary}>
                  {activeSession.sessionDate}
                </AppText>
              ) : null}
            </View>
            <AppButton
              label={activeSession ? t('manageSession') : t('openDayNow')}
              size="sm"
              variant={activeSession ? 'outline' : 'primary'}
              onPress={() =>
                navigation.navigate(activeSession ? 'FinancialSession' : 'OpenSession')
              }
            />
          </View>
        </AppCard>
      </Pressable>

      {/* Daily Net Commission Hero Card — Solid Primary Green (NO Gradients) */}
      <Animated.View entering={FadeInDown.duration(260)}>
        <AppCard tone="primary" style={styles.heroCard}>
          <View style={[styles.heroTop, { flexDirection: rowDir }]}>
            <AppText
              variant="body"
              color="rgba(255,255,255,0.88)"
              weight="medium"
              numberOfLines={1}
              style={styles.flex1}
            >
              {t('dailyNetCommission')}
            </AppText>
          </View>
          {financialSummary.isLoading ? (
            <SkeletonBlock width="58%" height={38} style={styles.heroAmount} />
          ) : financialSummary.isError || stats.netCommission == null ? (
            <AppText variant="caption" color="#FFFFFF" style={styles.heroAmount}>
              {t('error')}
            </AppText>
          ) : (
            <AppText variant="hero" color="#FFFFFF" numeric numberOfLines={1} style={styles.heroAmount}>
              {formatCurrency(stats.netCommission, language)}
            </AppText>
          )}
          <View style={[styles.heroFooter, { flexDirection: rowDir }]}>
            <AppText
              variant="caption"
              color="rgba(255,255,255,0.82)"
              numberOfLines={1}
              style={styles.flex1}
            >
              {t('instapayBalance')}: {formatCurrency(stats.totalInstaPay, language)}
            </AppText>
            {hasPermission('view_reports') ? (
              <Pressable
                onPress={() => navigation.navigate('MainTabs', { screen: 'ReportsTab' } as any)}
              >
                <AppText variant="caption" weight="bold" color="#FFFFFF" numberOfLines={1}>
                  {t('tabReports')}
                </AppText>
              </Pressable>
            ) : null}
          </View>
        </AppCard>
      </Animated.View>

      {/* Financial Overview: Cash in Drawer & Total Wallet Balances */}
      <View style={styles.sectionGap}>{overviewPair}</View>

      <View style={[styles.twoColRow, { flexDirection: rowDir, marginTop: spacing.md }]}>
        <AppCard style={styles.flex1}>
          <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
            {t('suspendedDebtBalance')}
          </AppText>
          <AppText variant="bodyLarge" weight="bold" color={colors.warning} numeric numberOfLines={1}>
            {formatCurrency(suspendedDrawerDebtBalance, language)}
          </AppText>
        </AppCard>
        <AppCard style={styles.flex1}>
          <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
            {t('availableDrawerBalance')}
          </AppText>
          <AppText variant="bodyLarge" weight="bold" color={colors.success} numeric numberOfLines={1}>
            {formatCurrency(availableDrawerBalance, language)}
          </AppText>
        </AppCard>
      </View>

      {/* Incoming & Outgoing */}
      <View style={[styles.twoColRow, { flexDirection: rowDir, marginTop: spacing.md }]}>
        <AppCard style={styles.flex1}>
          <View style={[styles.statHeader, { flexDirection: rowDir }]}>
            <View style={[styles.miniIcon, { backgroundColor: colors.successSoft }]}>
              <ArrowDownLeft size={16} color={colors.success} />
            </View>
            <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.flex1}>
              {t('totalIncoming')}
            </AppText>
          </View>
          {financialSummary.isLoading ? (
            <SkeletonBlock width="68%" height={20} style={styles.statValue} />
          ) : financialSummary.isError || stats.incoming == null ? (
            <AppText variant="caption" color={colors.danger}>{t('error')}</AppText>
          ) : (
            <AppText variant="bodyLarge" weight="bold" numeric numberOfLines={1} color={colors.success} style={styles.statValue}>
              {formatCurrency(stats.incoming, language)}
            </AppText>
          )}
        </AppCard>

        <AppCard style={styles.flex1}>
          <View style={[styles.statHeader, { flexDirection: rowDir }]}>
            <View style={[styles.miniIcon, { backgroundColor: colors.dangerSoft }]}>
              <ArrowUpRight size={16} color={colors.danger} />
            </View>
            <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.flex1}>
              {t('totalOutgoing')}
            </AppText>
          </View>
          {financialSummary.isLoading ? (
            <SkeletonBlock width="68%" height={20} style={styles.statValue} />
          ) : financialSummary.isError || stats.outgoing == null ? (
            <AppText variant="caption" color={colors.danger}>{t('error')}</AppText>
          ) : (
            <AppText variant="bodyLarge" weight="bold" numeric numberOfLines={1} color={colors.danger} style={styles.statValue}>
              {formatCurrency(stats.outgoing, language)}
            </AppText>
          )}
        </AppCard>
      </View>

      {hasPermission('view_balances') ? (
        <View style={[styles.twoColRow, { flexDirection: rowDir, marginTop: spacing.md }]}>
          <Pressable
            onPress={() => navigation.navigate('DebtDetails')}
            style={styles.flex1}
          >
            <AppCard tone="warning" style={styles.outstandingCard}>
              <View style={[styles.statHeader, { flexDirection: rowDir }]}>
                <View style={[styles.miniIcon, { backgroundColor: colors.warningSoft }]}>
                  <ArrowUpRight size={16} color={colors.warning} />
                </View>
                <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.flex1}>
                  {t('totalDebt')}
                </AppText>
              </View>
              {outstandingSummary.isLoading ? (
                <>
                  <SkeletonBlock width="76%" height={22} style={styles.statValue} />
                  <SkeletonBlock width="52%" height={12} />
                </>
              ) : outstandingSummary.isError || !outstandingSummary.data ? (
                <AppText variant="caption" color={colors.danger}>{t('error')}</AppText>
              ) : (
                <>
                  <AppText variant="bodyLarge" weight="bold" numeric numberOfLines={1} color={colors.warning} style={styles.statValue}>
                    {formatCurrency(outstandingSummary.data.debt.total_amount, language)}
                  </AppText>
                  <AppText variant="micro" color={colors.textMuted}>
                    {outstandingSummary.data.debt.count} {t('outstandingCount')}
                  </AppText>
                </>
              )}
            </AppCard>
          </Pressable>

          <Pressable
            onPress={() => navigation.navigate('CreditDetails')}
            style={styles.flex1}
          >
            <AppCard tone="soft" style={styles.outstandingCard}>
              <View style={[styles.statHeader, { flexDirection: rowDir }]}>
                <View style={[styles.miniIcon, { backgroundColor: colors.primarySoft }]}>
                  <ArrowDownLeft size={16} color={colors.primary} />
                </View>
                <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.flex1}>
                  {t('totalCredit')}
                </AppText>
              </View>
              {outstandingSummary.isLoading ? (
                <>
                  <SkeletonBlock width="76%" height={22} style={styles.statValue} />
                  <SkeletonBlock width="52%" height={12} />
                </>
              ) : outstandingSummary.isError || !outstandingSummary.data ? (
                <AppText variant="caption" color={colors.danger}>{t('error')}</AppText>
              ) : (
                <>
                  <AppText variant="bodyLarge" weight="bold" numeric numberOfLines={1} color={colors.primary} style={styles.statValue}>
                    {formatCurrency(outstandingSummary.data.credit.total_amount, language)}
                  </AppText>
                  <AppText variant="micro" color={colors.textMuted}>
                    {outstandingSummary.data.credit.count} {t('outstandingCount')}
                  </AppText>
                </>
              )}
            </AppCard>
          </Pressable>
        </View>
      ) : null}

      {/* Quick Actions */}
      <SectionHeader title={t('quickActions')} />
      <View style={[styles.quickRow, { flexDirection: rowDir }]}>
        {[
          {
            key: 'withdrawal' as const,
            label: t('withdrawal'),
            icon: ArrowUpRight,
            color: colors.danger,
            bg: colors.dangerSoft,
          },
          {
            key: 'deposit' as const,
            label: t('deposit'),
            icon: ArrowDownLeft,
            color: colors.success,
            bg: colors.successSoft,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Pressable
              key={item.key}
              onPress={() => navigation.navigate('CreateTransaction', { defaultType: item.key })}
              style={({ pressed }) => [
                styles.quickTile,
                {
                  backgroundColor: pressed ? colors.surfaceElevated : colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={[styles.quickIcon, { backgroundColor: item.bg }]}>
                <Icon size={22} color={item.color} strokeWidth={2} />
              </View>
              <AppText variant="body" weight="semiBold" align="center" numberOfLines={1}>
                {item.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {/* Wallet Balances Horizontal Scroll */}
      <SectionHeader
        title={t('walletBalances')}
        actionLabel={t('viewAll')}
        onAction={() => navigation.navigate('MainTabs', { screen: 'WalletsTab' } as any)}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[
          styles.walletStrip,
          { flexDirection: isRTL ? 'row-reverse' : 'row' },
        ]}
      >
        {activeWalletsList.map((w) => (
          <Pressable
            key={w.id}
            onPress={() =>
              navigation.navigate('AccountDetails', { accountType: 'wallet', accountId: w.id })
            }
            style={{ width: isTablet ? 250 : 210 }}
          >
            <AppCard style={styles.walletCard}>
              <View style={[styles.walletCardTop, { flexDirection: rowDir }]}>
                <View style={[styles.miniIcon, { backgroundColor: colors.primarySoft }]}>
                  <Smartphone size={16} color={colors.primary} />
                </View>
                <Badge label={w.provider} tone="neutral" />
              </View>
              <AppText variant="body" weight="bold" numberOfLines={1} style={styles.walletName}>
                {w.name}
              </AppText>
              <AppText variant="caption" color={colors.textMuted} numeric numberOfLines={1}>
                {maskPhone(w.phoneNumber)}
              </AppText>
              <AppText variant="titleMedium" weight="bold" color={colors.primary} numeric numberOfLines={1} style={styles.walletBal}>
                {formatCurrency(w.grossBalance, language)}
              </AppText>
            </AppCard>
          </Pressable>
        ))}
      </ScrollView>

      {/* Recent Transactions (Latest 5) */}
      <SectionHeader
        title={t('recentTransactions')}
        actionLabel={t('viewAll')}
        onAction={() => navigation.navigate('MainTabs', { screen: 'TransactionsTab' } as any)}
      />
      <View style={styles.txList}>
        {recentFive.map((tx) => (
          <TransactionListItem
            key={tx.id}
            tx={tx}
            onPress={() => navigation.navigate('TransactionDetails', { transactionId: tx.id })}
          />
        ))}
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  profileGroup: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  greetingWrap: {
    flex: 1,
  },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  sessionBanner: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  sessionRow: {
    alignItems: 'center',
    gap: spacing.md,
  },
  heroCard: {
    padding: spacing.xl,
    gap: spacing.sm,
  },
  heroTop: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  heroAmount: {
    marginVertical: 2,
  },
  heroFooter: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.18)',
  },
  sectionGap: {
    marginTop: spacing.md,
  },
  twoColRow: {
    gap: spacing.md,
  },
  statHeader: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  miniIcon: {
    width: 30,
    height: 30,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: {
    marginTop: spacing.sm,
  },
  outstandingCard: {
    minHeight: 118,
  },
  quickRow: {
    gap: spacing.md,
  },
  quickTile: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radii.lg,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    gap: spacing.sm,
  },
  quickIcon: {
    width: 46,
    height: 46,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletStrip: {
    gap: spacing.md,
    paddingBottom: 2,
  },
  walletCard: {
    gap: 6,
  },
  walletCardTop: {
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  walletName: {
    marginTop: 2,
  },
  walletBal: {
    marginTop: spacing.xs,
  },
  txList: {
    gap: spacing.sm,
  },
  flex1: { flex: 1, minWidth: 0 },
});
