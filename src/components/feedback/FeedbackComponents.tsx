import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { AppButton } from '../ui/AppButton';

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
  onAction?: () => void;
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
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const { colors, rowDir } = useAppTheme();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={[styles.overlay, { backgroundColor: colors.overlay }]} onPress={onCancel}>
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
              onPress={onCancel}
              variant="outline"
              style={styles.flex1}
            />
            <AppButton
              label={confirmLabel}
              onPress={onConfirm}
              variant={destructive ? 'danger' : 'primary'}
              style={styles.flex1}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
