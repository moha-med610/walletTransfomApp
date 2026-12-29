import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Smartphone, Zap } from 'lucide-react-native';
import { TransactionRecord } from '../../domain/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing } from '../../theme/tokens';
import { formatCurrency, formatDateCairo, formatTimeCairo } from '../../utils/format';
import { AppText } from '../ui/AppText';
import { Badge } from '../ui/Badge';

export function TransactionListItem({
  tx,
  onPress,
  showDate = false,
}: {
  tx: TransactionRecord;
  onPress: () => void;
  showDate?: boolean;
}) {
  const { colors, language, rowDir, textAlign, t } = useAppTheme();

  const typeConfig = {
    transfer: {
      icon: ArrowLeftRight,
      color: colors.info,
      bg: colors.infoSoft,
      label: t('transfer'),
    },
    withdrawal: {
      icon: ArrowUpRight,
      color: colors.danger,
      bg: colors.dangerSoft,
      label: t('withdrawal'),
    },
    deposit: {
      icon: ArrowDownLeft,
      color: colors.success,
      bg: colors.successSoft,
      label: t('deposit'),
    },
  }[tx.transactionType];

  const statusTone = {
    received_cash: 'success' as const,
    completed: 'success' as const,
    not_received_cash: 'warning' as const,
    cancelled: 'danger' as const,
  }[tx.status];

  const TypeIcon = typeConfig.icon;
  const ServiceIcon = tx.serviceType === 'instapay' ? Zap : Smartphone;
  const customerDisplay = tx.customerName?.trim() || t('unknownCustomer');

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? colors.surfaceElevated : colors.surface,
          borderColor: colors.border,
          flexDirection: rowDir,
        },
      ]}
    >
      <View style={[styles.iconBox, { backgroundColor: typeConfig.bg }]}>
        <TypeIcon size={18} color={typeConfig.color} strokeWidth={2} />
      </View>

      <View style={styles.main}>
        <View style={[styles.topLine, { flexDirection: rowDir }]}>
          <AppText variant="body" weight="semiBold" numberOfLines={1} style={styles.flex1}>
            {customerDisplay}
          </AppText>
          <AppText
            variant="body"
            weight="bold"
            numeric
            numberOfLines={1}
            color={tx.status === 'cancelled' ? colors.textMuted : colors.textPrimary}
            style={[styles.amountText, tx.status === 'cancelled' ? styles.strike : undefined]}
          >
            {formatCurrency(tx.amount, language)}
          </AppText>
        </View>

        <View style={[styles.metaLine, { flexDirection: rowDir }]}>
          <View style={[styles.serviceTag, { flexDirection: rowDir }]}>
            <ServiceIcon size={12} color={colors.textMuted} />
            <AppText variant="caption" color={colors.textSecondary} numberOfLines={1} style={styles.flexShrink}>
              {typeConfig.label} • {tx.serviceType === 'instapay' ? t('instapay') : t('wallet')}
            </AppText>
          </View>
          <AppText
            variant="caption"
            color={colors.primary}
            numeric
            weight="semiBold"
            numberOfLines={1}
            style={styles.commissionText}
          >
            {t('commission')}: {formatCurrency(tx.commission, language)}
          </AppText>
        </View>

        <View style={[styles.bottomLine, { flexDirection: rowDir }]}>
          <Badge label={t(tx.status)} tone={statusTone} />
          <AppText
            variant="micro"
            color={colors.textMuted}
            align={textAlign}
            numberOfLines={1}
            style={styles.flexShrink}
          >
            {showDate
              ? `${formatDateCairo(tx.originalTransactionDate, language)} • ${formatTimeCairo(tx.originalTransactionDate, language)}`
              : formatTimeCairo(tx.originalTransactionDate, language)}
          </AppText>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.md,
    alignItems: 'flex-start',
    overflow: 'hidden',
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    flexShrink: 0,
  },
  main: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  topLine: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  metaLine: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  serviceTag: {
    alignItems: 'center',
    gap: 4,
    flex: 1,
    minWidth: 0,
  },
  bottomLine: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  amountText: { flexShrink: 1, maxWidth: '48%' },
  commissionText: { flexShrink: 1, maxWidth: '52%' },
  flex1: { flex: 1, minWidth: 0 },
  flexShrink: { flexShrink: 1, minWidth: 0 },
  strike: { textDecorationLine: 'line-through' },
});
