import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ban, CheckCircle2, Clock, Edit3 } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import {
  useCancelTransactionMutation,
  useSettleOutstandingTransactionMutation,
} from '../../hooks/useFinancialQueries';
import { formatCurrency, formatDateTimeCairo } from '../../utils/format';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppButton } from '../../components/ui/AppButton';
import { Badge } from '../../components/ui/Badge';
import { AppInput } from '../../components/ui/AppInput';
import { ConfirmModal } from '../../components/feedback/FeedbackComponents';
import { spacing } from '../../theme/tokens';
import { createFinancialIdempotencyKey } from '../../services/financialService';

type Props = NativeStackScreenProps<RootStackParamList, 'TransactionDetails'>;

export function TransactionDetailsScreen({ navigation, route }: Props) {
  const { colors, t, language, rowDir } = useAppTheme();
  const tx = useFinanceStore((s) =>
    s.transactions.find((item) => item.id === route.params.transactionId)
  );
  const settleMutation = useSettleOutstandingTransactionMutation();
  const cancelTxMutation = useCancelTransactionMutation();
  const hasPermission = useFinanceStore((s) => s.hasPermission);

  const [cancelModal, setCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [settleModal, setSettleModal] = useState(false);
  const [settlementAmount, setSettlementAmount] = useState('');
  const [settlementIdempotencyKey, setSettlementIdempotencyKey] = useState('');

  if (!tx) {
    return (
      <ScreenContainer>
        <ScreenHeader title={t('transactionDetails')} onBack={() => navigation.goBack()} />
        <AppText>{t('noData')}</AppText>
      </ScreenContainer>
    );
  }

  const statusTone = {
    received_cash: 'success' as const,
    completed: 'success' as const,
    not_received_cash: 'warning' as const,
    cancelled: 'danger' as const,
  }[tx.status];

  const handleMarkReceived = async () => {
    const amount = Number(settlementAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > tx.remainingAmount) {
      Alert.alert(t('error'), t('invalidSettlementAmount'));
      return false;
    }
    const res = await settleMutation.mutateAsync({
      transactionId: tx.id,
      amount,
      idempotencyKey: settlementIdempotencyKey,
    });
    if (!res.ok) {
      Alert.alert(t('noSessionErrorTitle'), res.error ?? t('noSessionErrorBody'));
      return false;
    } else {
      Alert.alert(t('success'), res.warning ?? t('markedReceivedSuccess'));
      return true;
    }
  };

  const handleCancel = async () => {
    if (!cancelReason.trim()) {
      Alert.alert(t('warning'), t('val_required'));
      return;
    }
    const res = await cancelTxMutation.mutateAsync({ id: tx.id, reason: cancelReason.trim() });
    if (!res.ok) {
      Alert.alert(t('error'), res.error ?? t('error'));
      return;
    }
    setCancelModal(false);
    setCancelReason('');
    if (res.warning) Alert.alert(t('success'), res.warning);
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t('transactionDetails')}
        subtitle={`#${tx.id}`}
        onBack={() => navigation.goBack()}
      />

      <AppCard tone="primary" style={styles.heroCard}>
        <Badge label={t(tx.status)} tone={statusTone} />
        <AppText variant="hero" color="#FFFFFF" numeric style={{ marginTop: spacing.xs }}>
          {formatCurrency(tx.amount, language)}
        </AppText>
        <AppText variant="caption" color="rgba(255,255,255,0.86)">
          {t(tx.transactionType)} • {t(tx.serviceType)} • {tx.accountName}
        </AppText>
        {tx.settledAmount > 0 ? (
          <AppText variant="caption" color="rgba(255,255,255,0.86)" numeric>
            {t('outstandingAmount')}: {formatCurrency(tx.remainingAmount, language)}
          </AppText>
        ) : null}
      </AppCard>

      {/* Settlement action for pending debt or credit */}
      {tx.status === 'not_received_cash' ? (
        <View style={styles.actionGap}>
          <AppButton
            label={t('markAsReceived')}
            leftIcon={<CheckCircle2 size={18} color="#FFFFFF" />}
            onPress={() => {
              setSettlementAmount(String(tx.remainingAmount));
              setSettlementIdempotencyKey(createFinancialIdempotencyKey());
              setSettleModal(true);
            }}
            fullWidth
            size="lg"
          />
        </View>
      ) : null}

      {/* Details Card */}
      <AppCard style={styles.detailsCard}>
        <DetailRow label={t('customerName')} value={tx.customerName || t('unknownCustomer')} rowDir={rowDir} />
        <DetailRow label={t('customerPhone')} value={tx.customerPhone || '—'} rowDir={rowDir} />
        <DetailRow label={t('calculatedCommission')} value={formatCurrency(tx.calculatedCommission, language)} rowDir={rowDir} />
        <DetailRow
          label={t('commission')}
          value={formatCurrency(tx.commission, language)}
          valueColor={colors.primary}
          rowDir={rowDir}
        />
        {tx.commissionOverridden ? (
          <DetailRow label={t('overrideReason')} value={tx.commissionOverrideReason || '—'} rowDir={rowDir} />
        ) : null}
        <DetailRow label={t('originalDate')} value={formatDateTimeCairo(tx.originalTransactionDate, language)} rowDir={rowDir} />
        {tx.settledAmount > 0 ? (
          <>
            <DetailRow label={t('originalAmount')} value={formatCurrency(tx.amount, language)} rowDir={rowDir} />
            <DetailRow label={t('amountSettled')} value={formatCurrency(tx.settledAmount, language)} rowDir={rowDir} />
          </>
        ) : null}
        <DetailRow
          label={t('receiptDate')}
          value={tx.receivedAt ? formatDateTimeCairo(tx.receivedAt, language) : t('not_received_cash')}
          rowDir={rowDir}
        />
        {tx.settledAt ? (
          <DetailRow
            label={t('settlementDate')}
            value={formatDateTimeCairo(tx.settledAt, language)}
            rowDir={rowDir}
          />
        ) : null}
        <DetailRow label={t('createdBy')} value={tx.createdByName} rowDir={rowDir} />
        {tx.notes ? <DetailRow label={t('notes')} value={tx.notes} rowDir={rowDir} /> : null}
      </AppCard>

      {tx.settlementHistory.length > 0 ? (
        <>
          <AppText variant="titleMedium" weight="bold" style={styles.sectionTitle}>
            {t('settlementHistory')}
          </AppText>
          <AppCard style={styles.historyCard}>
            {tx.settlementHistory.map((settlement) => (
              <View key={settlement.id} style={[styles.historyRow, { flexDirection: rowDir }]}>
                <CheckCircle2 size={16} color={colors.success} />
                <View style={styles.flex1}>
                  <AppText variant="body" weight="semiBold" numeric>
                    {formatCurrency(settlement.amount, language)}
                  </AppText>
                  <AppText variant="caption" color={colors.textSecondary}>
                    {settlement.settledBy} • {formatDateTimeCairo(settlement.settledAt, language)}
                  </AppText>
                </View>
              </View>
            ))}
          </AppCard>
        </>
      ) : null}

      {/* Edit / Cancel Controls */}
      {tx.status !== 'cancelled' ? (
        <View style={[styles.btnRow, { flexDirection: rowDir }]}>
          {hasPermission('edit_transactions') ? (
            <AppButton
              label={t('edit')}
              variant="outline"
              leftIcon={<Edit3 size={16} color={colors.textPrimary} />}
              onPress={() => navigation.navigate('EditTransaction', { transactionId: tx.id })}
              style={styles.flex1}
            />
          ) : null}
          {hasPermission('cancel_transactions') ? (
            <AppButton
              label={t('cancelTransaction')}
              variant="danger"
              leftIcon={<Ban size={16} color="#FFFFFF" />}
              onPress={() => setCancelModal(true)}
              style={styles.flex1}
            />
          ) : null}
        </View>
      ) : null}

      {/* Status History */}
      <AppText variant="titleMedium" weight="bold" style={styles.sectionTitle}>
        {t('statusHistory')}
      </AppText>
      <AppCard style={styles.historyCard}>
        {tx.statusHistory.map((h) => (
          <View key={h.id} style={[styles.historyRow, { flexDirection: rowDir }]}>
            <Clock size={16} color={colors.primary} />
            <View style={styles.flex1}>
              <AppText variant="body" weight="semiBold">
                {t(h.newStatus)}
              </AppText>
              <AppText variant="caption" color={colors.textSecondary}>
                {h.changedBy} • {formatDateTimeCairo(h.changedAt, language)}
              </AppText>
              {h.reason ? (
                <AppText variant="caption" color={colors.textMuted}>
                  {h.reason}
                </AppText>
              ) : null}
            </View>
          </View>
        ))}
      </AppCard>

      {/* Audit Adjustments */}
      {tx.adjustments.length > 0 ? (
        <>
          <AppText variant="titleMedium" weight="bold" style={styles.sectionTitle}>
            {t('auditAdjustments')}
          </AppText>
          <AppCard style={styles.historyCard}>
            {tx.adjustments.map((adj) => (
              <View key={adj.id} style={styles.adjRow}>
                <AppText variant="body" weight="semiBold">
                  {adj.oldValue} → {adj.newValue}
                </AppText>
                <AppText variant="caption" color={colors.textSecondary}>
                  {adj.reason}
                </AppText>
                <AppText variant="micro" color={colors.textMuted}>
                  {adj.adjustedBy} • {formatDateTimeCairo(adj.adjustedAt, language)}
                </AppText>
              </View>
            ))}
          </AppCard>
        </>
      ) : null}

      <ConfirmModal
        visible={cancelModal}
        title={t('cancelTransaction')}
        confirmLabel={t('confirm')}
        cancelLabel={t('close')}
        destructive
        onConfirm={handleCancel}
        onCancel={() => setCancelModal(false)}
      >
        <AppInput
          label={t('cancelReason')}
          value={cancelReason}
          onChangeText={setCancelReason}
          requiredBadge
        />
      </ConfirmModal>

      <ConfirmModal
        visible={settleModal}
        title={
          tx.transactionType === 'withdrawal'
            ? t('confirmSettlement')
            : tx.transactionType === 'deposit'
              ? t('confirmCollection')
              : t('confirm')
        }
        confirmLabel={
          tx.transactionType === 'withdrawal'
            ? t('settleDebt')
            : tx.transactionType === 'deposit'
              ? t('collectCredit')
              : t('markAsReceived')
        }
        cancelLabel={t('close')}
        message={`${formatCurrency(tx.remainingAmount, language)} • ${tx.accountName}`}
        onConfirm={async () => {
          if (await handleMarkReceived()) {
            setSettleModal(false);
          }
        }}
        onCancel={() => setSettleModal(false)}
        loading={settleMutation.isPending}
      >
        <AppInput
          label={t('amountToSettle')}
          value={settlementAmount}
          onChangeText={(value) => {
            setSettlementAmount(value);
            setSettlementIdempotencyKey(createFinancialIdempotencyKey());
          }}
          keyboardType="decimal-pad"
        />
      </ConfirmModal>
    </ScreenContainer>
  );
}

function DetailRow({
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
    <View style={[styles.detailRow, { flexDirection: rowDir, borderBottomColor: colors.divider }]}>
      <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.detailLabel}>
        {label}
      </AppText>
      <AppText
        variant="body"
        weight="semiBold"
        numberOfLines={1}
        color={valueColor ?? colors.textPrimary}
        style={styles.detailVal}
      >
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  heroCard: { gap: 4, padding: spacing.xl },
  actionGap: { marginTop: spacing.md },
  detailsCard: { marginTop: spacing.md, gap: spacing.sm },
  detailRow: {
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs + 2,
    borderBottomWidth: 1,
    gap: spacing.md,
  },
  detailLabel: { flexShrink: 1, maxWidth: '45%' },
  detailVal: { flex: 1, minWidth: 0 },
  btnRow: { marginTop: spacing.md, gap: spacing.md },
  sectionTitle: { marginTop: spacing.xl, marginBottom: spacing.sm },
  historyCard: { gap: spacing.md },
  historyRow: { gap: spacing.md, alignItems: 'flex-start' },
  adjRow: { gap: 2 },
  flex1: { flex: 1, minWidth: 0 },
});
