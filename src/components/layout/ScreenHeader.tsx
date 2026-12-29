import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing } from '../../theme/tokens';
import { ArrowLeft, ArrowRight } from 'lucide-react-native';
import { AppText } from '../ui/AppText';

export function ScreenHeader({
  title,
  subtitle,
  onBack,
  rightAction,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightAction?: React.ReactNode;
}) {
  const { colors, isRTL, rowDir } = useAppTheme();
  const BackIcon = isRTL ? ArrowRight : ArrowLeft;

  return (
    <View style={[styles.header, { flexDirection: rowDir }]}>
      <View style={[styles.leftGroup, { flexDirection: rowDir }]}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            hitSlop={8}
            style={[
              styles.backBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <BackIcon size={20} color={colors.textPrimary} />
          </Pressable>
        ) : null}
        <View style={styles.titleWrap}>
          <AppText variant="titleLarge" numberOfLines={1}>
            {title}
          </AppText>
          {subtitle ? (
            <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
              {subtitle}
            </AppText>
          ) : null}
        </View>
      </View>
      {rightAction}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  leftGroup: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.md,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: {
    flex: 1,
  },
});
