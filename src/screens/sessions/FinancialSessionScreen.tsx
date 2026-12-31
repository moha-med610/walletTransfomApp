import React from 'react';
import { StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CalendarCheck2, Lock, PlayCircle } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { formatCurrency, formatDateTimeCairo } from '../../utils/format';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppButton } from '../../components/ui/AppButton';
import { Badge } from '../../components/ui/Badge';
import { spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'FinancialSession'>;

export function FinancialSessionScreen({ navigation }: Props) {
  const { colors, t, language, rowDir } = useAppTheme();
  const sessions = useFinanceStore((s) => s.sessions);
  const activeSession = useFinanceStore((s) => s.getActiveSession());
  const cashDrawerBalance = useFinanceStore((s) => s.cashDrawerBalance);
  const suspendedDrawerDebtBalance = useFinanceStore((s) => s.suspendedDrawerDebtBalance);
  const availableDrawerBalance = useFinanceStore((s) => s.availableDrawerBalance);
  const hasPermission = useFinanceStore((s) => s.hasPermission);
  const canManage = hasPermission('manage_sessions');
  const canViewBalances = hasPermission('view_balances');
  const wallets = useFinanceStore((s) => s.wallets);
  const instaPayAccounts = useFinanceStore((s) => s.instaPayAccounts);
  const grossWallets = wallets.reduce((sum, account) => sum + account.grossBalance, 0);
  const grossInstaPay = instaPayAccounts.reduce((sum, account) => sum + account.grossBalance, 0);

  return (
    <ScreenContainer>
      <ScreenHeader title={t('financialSession')} onBack={() => navigation.goBack()} />

      {activeSession ? (
        <AppCard tone="primary" style={styles.heroCard}>
          <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
            <Badge label={t('activeSessionLabel')} tone="success" />
            <CalendarCheck2 size={20} color="#FFFFFF" />
          </View>
          <AppText variant="titleLarge" color="#FFFFFF" style={{ marginTop: spacing.xs }}>
            {activeSession.sessionDate}
          </AppText>
          <AppText variant="caption" color="rgba(255,255,255,0.85)">
            {t('openedAt')}: {formatDateTimeCairo(activeSession.openedAt, language)}
          </AppText>
          <View style={[styles.heroMetrics, { flexDirection: rowDir }]}>
            <View style={styles.flex1}>
              <AppText variant="micro" color="rgba(255,255,255,0.75)" numberOfLines={1}>
                {t('openingBalance')}
              </AppText>
              <AppText variant="titleMedium" weight="bold" color="#FFFFFF" numeric numberOfLines={1}>
                {formatCurrency(activeSession.openingCashDrawer, language)}
              </AppText>
            </View>
            <View style={styles.flex1}>
              <AppText variant="micro" color="rgba(255,255,255,0.75)" numberOfLines={1}>
                {t('grossDrawerBalance')}
              </AppText>
              <AppText variant="titleMedium" weight="bold" color="#FFFFFF" numeric numberOfLines={1}>
                {formatCurrency(cashDrawerBalance, language)}
              </AppText>
            </View>
          </View>
          {canViewBalances ? (
            <View style={styles.balanceDetails}>
              <AppText variant="micro" color="rgba(255,255,255,0.9)" numeric>
                {t('availableDrawerBalance')}: {formatCurrency(availableDrawerBalance, language)} · {t('suspendedDebtBalance')}: {formatCurrency(suspendedDrawerDebtBalance, language)}
              </AppText>
              <AppText variant="micro" color="rgba(255,255,255,0.9)" numeric>
                {t('grossWalletBalance')}: {formatCurrency(grossWallets, language)}
              </AppText>
              <AppText variant="micro" color="rgba(255,255,255,0.9)" numeric>
                {t('instapayBalance')}: {formatCurrency(grossInstaPay, language)}
              </AppText>
            </View>
          ) : null}
        </AppCard>
      ) : (
        <AppCard tone="warning" style={styles.closedCard}>
          <AppText variant="titleMedium" weight="bold">
            {t('noSessionErrorTitle')}
          </AppText>
          <AppText variant="body" color={colors.textSecondary} style={{ marginTop: 4 }}>
            {t('sessionClosedBanner')}
          </AppText>
        </AppCard>
      )}

      {canManage ? (
        <View style={styles.actionGap}>
          {activeSession ? (
            <AppButton
              label={t('closeFinancialDay')}
              variant="danger"
              leftIcon={<Lock size={18} color="#FFFFFF" />}
              onPress={() => navigation.navigate('CloseSession')}
              fullWidth
              size="lg"
            />
          ) : (
            <AppButton
              label={t('openFinancialDay')}
              leftIcon={<PlayCircle size={18} color="#FFFFFF" />}
              onPress={() => navigation.navigate('OpenSession')}
              fullWidth
              size="lg"
            />
          )}
        </View>
      ) : null}

      <AppText variant="titleMedium" weight="bold" style={styles.sectionTitle}>
        {t('sessionHistory')}
      </AppText>
      <View style={styles.historyList}>
        {sessions.map((ses) => (
          <AppCard key={ses.id} style={styles.sessionItem}>
            <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
              <AppText variant="bodyLarge" weight="bold">
                {ses.sessionDate}
              </AppText>
              <Badge
                label={ses.status === 'open' ? t('activeSessionLabel') : t('sessionLocked')}
                tone={ses.status === 'open' ? 'success' : 'neutral'}
              />
            </View>
            <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
              <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.flex1}>
                {t('openingBalance')}: {formatCurrency(ses.openingCashDrawer, language)}
              </AppText>
              {ses.closingCashDrawer !== undefined ? (
                <AppText variant="caption" weight="semiBold" color={colors.primary} numberOfLines={1} style={styles.flexShrink}>
                  {t('closingBalances')}: {formatCurrency(ses.closingCashDrawer, language)}
                </AppText>
              ) : null}
            </View>
            {ses.notes ? (
              <AppText variant="micro" color={colors.textMuted}>
                {ses.notes}
              </AppText>
            ) : null}
          </AppCard>
        ))}
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  heroCard: { padding: spacing.xl, gap: 4 },
  heroMetrics: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'space-between',
  },
  balanceDetails: { marginTop: spacing.sm, gap: 4 },
  closedCard: { padding: spacing.xl },
  actionGap: { marginTop: spacing.md },
  sectionTitle: { marginTop: spacing.xl, marginBottom: spacing.sm },
  historyList: { gap: spacing.sm },
  sessionItem: { gap: 6 },
  rowBetween: { alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  flex1: { flex: 1, minWidth: 0 },
  flexShrink: { flexShrink: 1, minWidth: 0 },
});
