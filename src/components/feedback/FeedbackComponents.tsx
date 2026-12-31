import React from 'react';
import { DimensionValue, Modal, Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { AppButton } from '../ui/AppButton';
import { ScreenContainer } from '../layout/ScreenContainer';

export function SkeletonBlock({
  width,
  height = 16,
  radius = radii.sm,
  style,
}: {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useAppTheme();
  return (
    <View
      accessible={false}
      style={[
        styles.skeletonBlock,
        { width, height, borderRadius: radius, backgroundColor: colors.surfaceElevated },
        style,
      ]}
    />
  );
}

export function SkeletonTransactionList({ count = 4 }: { count?: number }) {
  const { colors, rowDir } = useAppTheme();
  return (
    <View style={styles.skeletonList}>
      {Array.from({ length: count }, (_, index) => (
        <View
          key={index}
          style={[
            styles.skeletonTransaction,
            { flexDirection: rowDir, backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SkeletonBlock width={40} height={40} radius={12} />
          <View style={styles.skeletonTransactionBody}>
            <View style={[styles.skeletonLineRow, { flexDirection: rowDir }]}>
              <SkeletonBlock width="45%" height={14} />
              <SkeletonBlock width="28%" height={14} />
            </View>
            <SkeletonBlock width="62%" height={11} />
            <View style={[styles.skeletonLineRow, { flexDirection: rowDir }]}>
              <SkeletonBlock width={68} height={20} radius={10} />
              <SkeletonBlock width="34%" height={10} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

export function ScreenSkeleton({
  variant = 'dashboard',
}: {
  variant?: 'dashboard' | 'list' | 'details' | 'form' | 'report';
}) {
  const { colors, rowDir, t } = useAppTheme();

  return (
    <ScreenContainer>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={t('loading')}
        style={styles.screenSkeleton}
      >
        <View style={[styles.skeletonHeader, { flexDirection: rowDir }]}>
          <View style={styles.skeletonHeaderText}>
            <SkeletonBlock width="56%" height={20} />
            <SkeletonBlock width="34%" height={12} />
          </View>
          <SkeletonBlock width={42} height={42} radius={14} />
        </View>
        {variant === 'dashboard' ? (
          <>
            <SkeletonBlock height={132} radius={16} />
            <View style={[styles.skeletonMetrics, { flexDirection: rowDir }]}>
              <SkeletonBlock height={96} radius={16} style={styles.skeletonFlex} />
              <SkeletonBlock height={96} radius={16} style={styles.skeletonFlex} />
            </View>
            <SkeletonBlock width="42%" height={18} />
            <SkeletonTransactionList count={3} />
          </>
        ) : null}
        {variant === 'list' ? (
          <>
            <SkeletonBlock height={88} radius={16} />
            <SkeletonBlock height={46} radius={12} />
            <View style={[styles.skeletonMetrics, { flexDirection: rowDir }]}>
              <SkeletonBlock height={38} radius={12} style={styles.skeletonFlex} />
              <SkeletonBlock height={38} radius={12} style={styles.skeletonFlex} />
            </View>
            <SkeletonTransactionList />
          </>
        ) : null}
        {variant === 'details' ? (
          <>
            <SkeletonBlock height={154} radius={16} />
            <View style={[styles.skeletonDetails, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {Array.from({ length: 6 }, (_, index) => (
                <View key={index} style={[styles.skeletonLineRow, { flexDirection: rowDir }]}>
                  <SkeletonBlock width="34%" height={12} />
                  <SkeletonBlock width="46%" height={14} />
                </View>
              ))}
            </View>
          </>
        ) : null}
        {variant === 'form' ? (
          <View style={styles.skeletonForm}>
            {Array.from({ length: 5 }, (_, index) => (
              <View key={index} style={styles.skeletonFormField}>
                <SkeletonBlock width="38%" height={12} />
                <SkeletonBlock height={48} radius={12} />
              </View>
            ))}
            <SkeletonBlock height={48} radius={12} />
          </View>
        ) : null}
        {variant === 'report' ? (
          <>
            <View style={[styles.skeletonMetrics, { flexDirection: rowDir }]}>
              <SkeletonBlock height={44} radius={12} style={styles.skeletonFlex} />
              <SkeletonBlock height={44} radius={12} style={styles.skeletonFlex} />
            </View>
            <SkeletonBlock height={116} radius={16} />
            <View style={[styles.skeletonDetails, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {Array.from({ length: 7 }, (_, index) => (
                <View key={index} style={[styles.skeletonLineRow, { flexDirection: rowDir }]}>
                  <SkeletonBlock width="40%" height={12} />
                  <SkeletonBlock width="30%" height={14} />
                </View>
              ))}
            </View>
          </>
        ) : null}
      </View>
    </ScreenContainer>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void | Promise<unknown>;
}) {
  const { colors } = useAppTheme();

  return (
    <View style={styles.emptyWrap}>
      <View style={[styles.iconCircle, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
        {icon}
      </View>
      <AppText variant="titleMedium" align="center" weight="semiBold">
        {title}
      </AppText>
      {description ? (
        <AppText variant="body" color={colors.textSecondary} align="center" style={styles.emptyDesc}>
          {description}
        </AppText>
      ) : null}
      {actionLabel && onAction ? (
        <AppButton label={actionLabel} onPress={onAction} size="sm" style={styles.emptyBtn} />
      ) : null}
    </View>
  );
}

export function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive = false,
  onConfirm,
  onCancel,
  children,
  loading = false,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<unknown>;
  onCancel: () => void;
  children?: React.ReactNode;
  loading?: boolean;
}) {
  const { colors, rowDir } = useAppTheme();
  const [confirming, setConfirming] = React.useState(false);
  const confirmingRef = React.useRef(false);
  const isBusy = loading || confirming;

  const handleConfirm = async () => {
    if (isBusy || confirmingRef.current) return;

    const result = onConfirm();
    if (!result || typeof result.then !== 'function') return;

    confirmingRef.current = true;
    setConfirming(true);
    try {
      await result;
    } finally {
      confirmingRef.current = false;
      setConfirming(false);
    }
  };

  const handleCancel = () => {
    if (!isBusy) onCancel();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleCancel}>
      <Pressable style={[styles.overlay, { backgroundColor: colors.overlay }]} onPress={handleCancel}>
        <Pressable
          style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => {}}
        >
          <AppText variant="titleMedium" weight="bold">
            {title}
          </AppText>
          {message ? (
            <AppText variant="body" color={colors.textSecondary} style={{ marginTop: spacing.xs }}>
              {message}
            </AppText>
          ) : null}
          {children ? <View style={{ marginTop: spacing.md }}>{children}</View> : null}
          <View style={[styles.modalActions, { flexDirection: rowDir }]}>
            <AppButton
              label={cancelLabel}
              onPress={handleCancel}
              variant="outline"
              disabled={isBusy}
              style={styles.flex1}
            />
            <AppButton
              label={confirmLabel}
              onPress={handleConfirm}
              variant={destructive ? 'danger' : 'primary'}
              loading={isBusy}
              style={styles.flex1}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  skeletonBlock: { overflow: 'hidden' },
  screenSkeleton: { gap: spacing.lg, paddingTop: spacing.md },
  skeletonHeader: { alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: spacing.sm },
  skeletonHeaderText: { flex: 1, gap: spacing.sm },
  skeletonMetrics: { gap: spacing.md },
  skeletonFlex: { flex: 1 },
  skeletonList: { gap: spacing.md },
  skeletonTransaction: { alignItems: 'flex-start', gap: spacing.md, borderWidth: 1, borderRadius: radii.lg, padding: spacing.md },
  skeletonTransactionBody: { flex: 1, gap: spacing.sm },
  skeletonLineRow: { alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  skeletonDetails: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, gap: spacing.lg },
  skeletonForm: { gap: spacing.lg },
  skeletonFormField: { gap: spacing.sm },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.xl,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emptyDesc: {
    marginTop: spacing.xs,
    maxWidth: 300,
  },
  emptyBtn: {
    marginTop: spacing.lg,
  },
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.xl,
  },
  modalActions: {
    marginTop: spacing.xl,
    gap: spacing.md,
  },
  flex1: {
    flex: 1,
  },
});
