import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Download, Plus, Receipt, Search } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { ServiceType, TransactionType } from '../../domain/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppInput } from '../../components/ui/AppInput';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { TransactionListItem } from '../../components/ui/TransactionListItem';
import { EmptyState } from '../../components/feedback/FeedbackComponents';
import { AppButton } from '../../components/ui/AppButton';
import { AppText } from '../../components/ui/AppText';
import { radii, spacing } from '../../theme/tokens';
import { createTransactionPdfReport } from '../../domain/transactionPdfReport';
import { exportTransactionsPdfReport } from '../../services/reportExportService';

export function TransactionsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors, t, isRTL, rowDir, language } = useAppTheme();
  const transactions = useFinanceStore((s) => s.transactions);

  const [tab, setTab] = useState<'all' | 'pending'>('all');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [serviceFilter, setServiceFilter] = useState<'all' | ServiceType>('all');
  const [exportingPdf, setExportingPdf] = useState(false);

  const exportPdf = async () => {
    setExportingPdf(true);
    try {
      const report = createTransactionPdfReport(
        transactions,
        language,
        {
          title: t('transactionReportTitle'),
          scopeLabel: t('allTransactions'),
          transactionCountLabel: t('transactionCountLabel'),
          totalDepositsLabel: t('totalDepositsLabel'),
          totalWithdrawalsLabel: t('totalWithdrawalsLabel'),
          transactionIdLabel: t('transactionIdLabel'),
          customerNameLabel: t('customerName'),
          transactionTypeLabel: t('transactionTypeLabel'),
          transactionAmountLabel: t('transactionAmountLabel'),
          transactionAccountLabel: t('transactionAccountLabel'),
          transactionDateLabel: t('transactionDateLabel'),
          transactionTimeLabel: t('transactionTimeLabel'),
          transactionStatusLabel: t('transactionStatusLabel'),
          transactionNotesLabel: t('transactionNotesLabel'),
          debtLabel: t('debtStatusNotReceived'),
          creditLabel: t('creditStatusNotReceived'),
          debtSettlementLabel: t('debtSettlementReport'),
          creditCollectionLabel: t('creditCollectionReport'),
          settlementStatusLabel: t('settlementStatusLabel'),
          serviceLabel: (service) => t(service),
          typeLabel: (type) => t(type),
          statusLabel: (status) => t(status),
        }
      );
      await exportTransactionsPdfReport(report);
      Alert.alert(t('success'), t('pdfReportExported'));
    } catch (error) {
      Alert.alert(t('exportFailed'), error instanceof Error ? error.message : String(error));
    } finally {
      setExportingPdf(false);
    }
  };

  const pendingCount = useMemo(
    () => transactions.filter((tx) =>
      tx.status === 'not_received_cash'
      && (tx.transactionType === 'withdrawal' || tx.transactionType === 'deposit')
    ).length,
    [transactions]
  );

  const filtered = useMemo(() => {
    return transactions.filter((tx) => {
      if (tx.transactionType !== 'withdrawal' && tx.transactionType !== 'deposit') return false;
      if (tab === 'pending' && tx.status !== 'not_received_cash') return false;
      if (typeFilter !== 'all' && tx.transactionType !== typeFilter) return false;
      if (serviceFilter !== 'all' && tx.serviceType !== serviceFilter) return false;
      if (search.trim().length > 0) {
        const q = search.trim().toLowerCase();
        const nameMatch = (tx.customerName ?? '').toLowerCase().includes(q);
        const phoneMatch = (tx.customerPhone ?? '').includes(q);
        const accMatch = tx.accountName.toLowerCase().includes(q);
        const idMatch = tx.id.toLowerCase().includes(q);
        if (!nameMatch && !phoneMatch && !accMatch && !idMatch) return false;
      }
      return true;
    });
  }, [transactions, tab, typeFilter, serviceFilter, search]);

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t('tabTransactions')}
        rightAction={
          <AppButton
            label={t('add')}
            size="sm"
            leftIcon={<Plus size={16} color="#FFFFFF" />}
            onPress={() => navigation.navigate('CreateTransaction')}
          />
        }
      />

      <View style={styles.exportRow}>
        <AppButton
          label={t('exportPdf')}
          size="sm"
          variant="outline"
          leftIcon={<Download size={16} color={colors.success} />}
          onPress={() => void exportPdf()}
          loading={exportingPdf}
        />
      </View>

      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { value: 'all', label: t('allTransactions') },
          {
            value: 'pending',
            label: `${t('outstandingCount')}${pendingCount > 0 ? ` (${pendingCount})` : ''}`,
          },
        ]}
      />

      <View style={styles.searchWrap}>
        <AppInput
          value={search}
          onChangeText={setSearch}
          placeholder={t('search')}
          leftIcon={<Search size={18} color={colors.textMuted} />}
        />
      </View>

      {/* Filter Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.chipsRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}
      >
        {(['all', 'withdrawal', 'deposit'] as const).map((item) => {
          const active = typeFilter === item;
          return (
            <Pressable
              key={item}
              onPress={() => setTypeFilter(item)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? colors.primary : colors.surface,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <AppText variant="caption" weight="semiBold" color={active ? '#FFFFFF' : colors.textSecondary}>
                {item === 'all' ? t('all') : t(item)}
              </AppText>
            </Pressable>
          );
        })}

        <View style={[styles.chipDivider, { backgroundColor: colors.border }]} />

        {(['all', 'wallet', 'instapay'] as const).map((srv) => {
          const active = serviceFilter === srv;
          return (
            <Pressable
              key={srv}
              onPress={() => setServiceFilter(srv)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? colors.primaryDark : colors.surface,
                  borderColor: active ? colors.primaryDark : colors.border,
                },
              ]}
            >
              <AppText variant="caption" weight="semiBold" color={active ? '#FFFFFF' : colors.textSecondary}>
                {srv === 'all' ? t('all') : t(srv)}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={[styles.countRow, { flexDirection: rowDir }]}>
        <AppText variant="caption" color={colors.textMuted}>
          {filtered.length} {t('tabTransactions')}
        </AppText>
        {(typeFilter !== 'all' || serviceFilter !== 'all' || search.length > 0) ? (
          <Pressable
            onPress={() => {
              setTypeFilter('all');
              setServiceFilter('all');
              setSearch('');
            }}
          >
            <AppText variant="caption" weight="semiBold" color={colors.primary}>
              {t('reset')}
            </AppText>
          </Pressable>
        ) : null}
      </View>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Receipt size={26} color={colors.textMuted} />}
          title={t('noResults')}
          actionLabel={t('newTransaction')}
          onAction={() => navigation.navigate('CreateTransaction')}
        />
      ) : (
        <View style={styles.list}>
          {filtered.map((tx) => (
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
  exportRow: {
    alignItems: 'flex-end',
    margin: spacing.md,
  },
  searchWrap: {
    marginTop: spacing.md,
  },
  chipsRow: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  chipDivider: {
    width: 1,
    height: 20,
    marginHorizontal: 2,
  },
  countRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  list: {
    gap: spacing.sm,
  },
});
