import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CheckCircle2, Edit3, Filter, Search } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import {
  OutstandingTransactionItem,
  useOutstandingTransactionsQuery,
  useSettleOutstandingTransactionMutation,
} from '../../hooks/useFinancialQueries';
import { formatCurrency, formatDateTimeCairo } from '../../utils/format';
import { createFinancialIdempotencyKey } from '../../services/financialService';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { Badge } from '../../components/ui/Badge';
import {
  ConfirmModal,
  EmptyState,
  SkeletonBlock,
  SkeletonTransactionList,
} from '../../components/feedback/FeedbackComponents';
import { radii, spacing } from '../../theme/tokens';

type OutstandingKind = 'debt' | 'credit';

export function DebtDetailsScreen(props: NativeStackScreenProps<RootStackParamList, 'DebtDetails'>) {
  return <OutstandingDetails {...props} kind="debt" />;
}

export function CreditDetailsScreen(props: NativeStackScreenProps<RootStackParamList, 'CreditDetails'>) {
  return <OutstandingDetails {...props} kind="credit" />;
}

function OutstandingDetails({
  navigation,
  kind,
}: {
  navigation:
    | NativeStackScreenProps<RootStackParamList, 'DebtDetails'>['navigation']
    | NativeStackScreenProps<RootStackParamList, 'CreditDetails'>['navigation'];
  kind: OutstandingKind;
}) {
  const { colors, t, language, rowDir, isRTL } = useAppTheme();
  const wallets = useFinanceStore((s) => s.wallets);
  const instaPayAccounts = useFinanceStore((s) => s.instaPayAccounts);
  const companyId = useFinanceStore((s) => s.company.id);
  const hasPermission = useFinanceStore((s) => s.hasPermission);
  const settleMutation = useSettleOutstandingTransactionMutation();

  const [search, setSearch] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [selected, setSelected] = useState<OutstandingTransactionItem | null>(null);
  const [settlementAmount, setSettlementAmount] = useState('');
  const [settlementIdempotencyKey, setSettlementIdempotencyKey] = useState('');

  const dateParams = useMemo(() => {
    const toIsoStart = (value: string) => {
      if (!value.trim()) return null;
      const date = new Date(`${value}T00:00:00.000Z`);
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    };
    const from = toIsoStart(dateFrom);
    let to = toIsoStart(dateTo);
    if (to) {
      const end = new Date(to);
      end.setUTCDate(end.getUTCDate() + 1);
      to = end.toISOString();
    }
    return { from, to };
  }, [dateFrom, dateTo]);

  const query = useOutstandingTransactionsQuery({
    companyId,
    kind,
    search,
    accountId,
    dateFrom: dateParams.from,
    dateTo: dateParams.to,
    sort,
  });
  const refetchOutstanding = query.refetch;
  const previouslyFocused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (previouslyFocused.current) {
        void refetchOutstanding();
      }
      previouslyFocused.current = true;
    }, [refetchOutstanding])
  );

  const pages = query.data?.pages ?? [];
  const firstPage = pages[0];
  const transactions = pages.flatMap((page) => page.items);
  const accountOptions = useMemo(
    () => [
      ...wallets.filter((item) => item.isActive).map((item) => ({ id: item.id, name: item.name })),
      ...instaPayAccounts
        .filter((item) => item.isActive)
        .map((item) => ({ id: item.id, name: item.name })),
    ],
    [wallets, instaPayAccounts]
  );

  const handleSettlement = async () => {
    if (!selected) return;
    const amount = Number(settlementAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > selected.remaining_amount) {
      Alert.alert(t('error'), t('invalidSettlementAmount'));
      return;
    }
    const result = await settleMutation.mutateAsync({
      transactionId: selected.id,
      amount,
      idempotencyKey: settlementIdempotencyKey,
    });
    if (!result.ok) {
      Alert.alert(t('error'), result.error ?? t('error'));
      return;
    }
    setSelected(null);
    Alert.alert(
      t('success'),
      kind === 'debt' ? t('settlementSuccess') : t('collectionSuccess')
    );
  };

  const title = kind === 'debt' ? t('debtDetails') : t('creditDetails');
  const actionLabel = kind === 'debt' ? t('settleDebt') : t('collectCredit');

  return (
    <ScreenContainer>
      <ScreenHeader title={title} onBack={() => navigation.goBack()} />

      <AppCard tone={kind === 'debt' ? 'warning' : 'soft'} style={styles.summaryCard}>
        <AppText variant="caption" color={colors.textSecondary}>
          {t('outstandingAmount')}
        </AppText>
        {query.isLoading ? (
          <SkeletonBlock width="72%" height={28} />
        ) : query.isError ? (
          <AppText variant="caption" color={colors.danger}>{t('error')}</AppText>
        ) : firstPage ? (
          <AppText variant="hero" weight="bold" numeric color={kind === 'debt' ? colors.warning : colors.primary}>
            {formatCurrency(firstPage.total_amount, language)}
          </AppText>
        ) : null}
        <View style={[styles.summaryFooter, { flexDirection: rowDir }]}>
          {!query.isLoading && !query.isError && firstPage ? (
            <Badge
              label={`${firstPage.count} ${t('outstandingCount')}`}
              tone="neutral"
            />
          ) : null}
        </View>
      </AppCard>

      <View style={styles.searchWrap}>
        <AppInput
          value={search}
          onChangeText={setSearch}
          placeholder={`${t('search')} ${t('customerName')} / ${t('customerPhone')}`}
          leftIcon={<Search size={18} color={colors.textMuted} />}
        />
      </View>

      <View style={[styles.filterHeader, { flexDirection: rowDir }]}>
        <View style={[styles.filterTitle, { flexDirection: rowDir }]}>
          <Filter size={16} color={colors.textSecondary} />
          <AppText variant="caption" weight="semiBold" color={colors.textSecondary}>
            {t('filter')}
          </AppText>
        </View>
        {(accountId || dateFrom || dateTo) ? (
          <Pressable
            onPress={() => {
              setAccountId(null);
              setDateFrom('');
              setDateTo('');
            }}
          >
            <AppText variant="caption" weight="semiBold" color={colors.primary}>
              {t('reset')}
            </AppText>
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.chipsRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}
      >
        <Pressable
          onPress={() => setAccountId(null)}
          style={[
            styles.chip,
            {
              backgroundColor: accountId === null ? colors.primary : colors.surface,
              borderColor: accountId === null ? colors.primary : colors.border,
            },
          ]}
        >
          <AppText variant="caption" weight="semiBold" color={accountId === null ? '#FFFFFF' : colors.textSecondary}>
            {t('all')}
          </AppText>
        </Pressable>
        {accountOptions.map((account) => {
          const active = accountId === account.id;
          return (
            <Pressable
              key={account.id}
              onPress={() => setAccountId(account.id)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? colors.primaryDark : colors.surface,
                  borderColor: active ? colors.primaryDark : colors.border,
                },
              ]}
            >
              <AppText variant="caption" weight="semiBold" color={active ? '#FFFFFF' : colors.textSecondary}>
                {account.name}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={[styles.dateRow, { flexDirection: rowDir }]}>
        <AppInput
          value={dateFrom}
          onChangeText={setDateFrom}
          placeholder="YYYY-MM-DD"
          label={t('dateFrom')}
          containerStyle={styles.flex1}
        />
        <AppInput
          value={dateTo}
          onChangeText={setDateTo}
          placeholder="YYYY-MM-DD"
          label={t('dateTo')}
          containerStyle={styles.flex1}
        />
      </View>

      <View style={[styles.sortRow, { flexDirection: rowDir }]}>
        {(['newest', 'oldest'] as const).map((value) => {
          const active = sort === value;
          return (
            <Pressable
              key={value}
              onPress={() => setSort(value)}
              style={[
                styles.sortChip,
                {
                  backgroundColor: active ? colors.surfaceElevated : colors.surface,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <AppText variant="caption" weight="semiBold" color={active ? colors.primary : colors.textSecondary}>
                {value === 'newest' ? t('newestFirst') : t('oldestFirst')}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {query.isLoading ? (
        <SkeletonTransactionList count={4} />
      ) : query.isError ? (
        <EmptyState
          icon={<Filter size={26} color={colors.danger} />}
          title={t('error')}
          description={
            query.error instanceof Error ? query.error.message : String(query.error)
          }
          actionLabel={t('reset')}
          onAction={() => query.refetch()}
        />
      ) : transactions.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 size={26} color={colors.textMuted} />}
          title={kind === 'debt' ? t('noOutstandingDebt') : t('noOutstandingCredit')}
        />
      ) : (
        <View style={styles.list}>
          {transactions.map((item) => (
            <OutstandingListItem
              key={item.id}
              item={item}
              kind={kind}
              actionLabel={actionLabel}
              canEdit={hasPermission('edit_transactions')}
              onOpen={() => navigation.navigate('TransactionDetails', { transactionId: item.id })}
              onEdit={() => navigation.navigate('EditTransaction', { transactionId: item.id })}
              onSettle={() => {
                setSelected(item);
                setSettlementAmount(String(item.remaining_amount));
                setSettlementIdempotencyKey(createFinancialIdempotencyKey());
              }}
            />
          ))}
          {query.hasNextPage ? (
            <AppButton
              label={t('loadMore')}
              variant="outline"
              onPress={() => query.fetchNextPage()}
              loading={query.isFetchingNextPage}
              fullWidth
            />
          ) : null}
        </View>
      )}

      <ConfirmModal
        visible={selected !== null}
        title={kind === 'debt' ? t('confirmSettlement') : t('confirmCollection')}
        confirmLabel={actionLabel}
        cancelLabel={t('cancel')}
        onConfirm={handleSettlement}
        onCancel={() => setSelected(null)}
        loading={settleMutation.isPending}
      >
        {selected ? (
          <View style={styles.confirmDetails}>
            <AppText variant="titleMedium" weight="bold" numeric align="center">
              {formatCurrency(selected.remaining_amount, language)}
            </AppText>
            <AppText variant="caption" color={colors.textSecondary} align="center">
              {selected.account_name || t('account')}
              {selected.account_number ? ` • ${selected.account_number}` : ''}
            </AppText>
            <AppInput
              label={t('amountToSettle')}
              value={settlementAmount}
              onChangeText={(value) => {
                setSettlementAmount(value);
                setSettlementIdempotencyKey(createFinancialIdempotencyKey());
              }}
              keyboardType="decimal-pad"
            />
          </View>
        ) : null}
      </ConfirmModal>
    </ScreenContainer>
  );
}

function OutstandingListItem({
  item,
  kind,
  actionLabel,
  canEdit,
  onOpen,
  onEdit,
  onSettle,
}: {
  item: OutstandingTransactionItem;
  kind: OutstandingKind;
  actionLabel: string;
  canEdit: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onSettle: () => void;
}) {
  const { colors, t, language, rowDir } = useAppTheme();

  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [
        styles.itemCard,
        {
          backgroundColor: pressed ? colors.surfaceElevated : colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={[styles.itemHeader, { flexDirection: rowDir }]}>
        <View style={styles.flex1}>
          <AppText variant="body" weight="bold" numberOfLines={1}>
            {item.customer_name || t('unknownCustomer')}
          </AppText>
          <AppText variant="caption" color={colors.textSecondary} numeric numberOfLines={1}>
            {item.customer_phone || '—'}
          </AppText>
        </View>
        <AppText variant="bodyLarge" weight="bold" numeric color={kind === 'debt' ? colors.warning : colors.primary}>
          {formatCurrency(item.remaining_amount, language)}
        </AppText>
      </View>

      {item.remaining_amount < item.amount ? (
        <DetailLabel label={t('originalAmount')} value={formatCurrency(item.amount, language)} />
      ) : null}
      <View style={[styles.metaGrid, { flexDirection: rowDir }]}>
        <DetailLabel label={t('commission')} value={formatCurrency(item.commission, language)} />
        <DetailLabel label={t('account')} value={item.account_name || item.account_number || '—'} />
      </View>
      <DetailLabel
        label={t('originalDate')}
        value={formatDateTimeCairo(item.original_transaction_date, language)}
      />
      {item.notes ? <DetailLabel label={t('notes')} value={item.notes} /> : null}

      <View style={[styles.itemActions, { flexDirection: rowDir }]}>
        {canEdit ? (
          <AppButton
            label={t('edit')}
            variant="outline"
            size="sm"
            leftIcon={<Edit3 size={15} color={colors.textPrimary} />}
            onPress={onEdit}
            style={styles.flex1}
          />
        ) : null}
        {canEdit ? (
          <AppButton
            label={actionLabel}
            size="sm"
            leftIcon={<CheckCircle2 size={15} color="#FFFFFF" />}
            onPress={onSettle}
            style={styles.flex1}
          />
        ) : null}
      </View>
    </Pressable>
  );
}

function DetailLabel({ label, value }: { label: string; value: string }) {
  const { colors, rowDir } = useAppTheme();
  return (
    <View style={[styles.detailLabel, { flexDirection: rowDir }]}>
      <AppText variant="micro" color={colors.textMuted}>
        {label}
      </AppText>
      <AppText variant="caption" weight="semiBold" numberOfLines={2}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  summaryCard: { gap: 4, marginTop: spacing.sm, padding: spacing.xl },
  summaryFooter: { alignItems: 'center', marginTop: spacing.sm },
  searchWrap: { marginTop: spacing.md },
  filterHeader: { alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md },
  filterTitle: { alignItems: 'center', gap: spacing.xs },
  chipsRow: { gap: spacing.sm, paddingVertical: spacing.sm, alignItems: 'center' },
  chip: { borderWidth: 1, borderRadius: radii.full, paddingHorizontal: spacing.md, paddingVertical: 7 },
  dateRow: { gap: spacing.sm },
  sortRow: { gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.sm },
  sortChip: { flex: 1, alignItems: 'center', borderWidth: 1, borderRadius: radii.md, paddingVertical: 9 },
  stateText: { marginTop: spacing.xxl },
  list: { gap: spacing.md, marginTop: spacing.sm },
  itemCard: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.md, gap: spacing.sm },
  itemHeader: { alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  metaGrid: { gap: spacing.md },
  detailLabel: { flex: 1, alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  itemActions: { gap: spacing.sm, marginTop: spacing.xs },
  confirmDetails: { alignItems: 'center', gap: spacing.xs },
  flex1: { flex: 1 },
});
