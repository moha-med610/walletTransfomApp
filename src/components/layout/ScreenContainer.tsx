import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { useResponsive } from '../../utils/responsive';
import { spacing } from '../../theme/tokens';
import { AppText } from '../ui/AppText';

export function ScreenContainer({
  children,
  scroll = true,
  edges = ['top'],
  contentStyle,
  footer,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
  contentStyle?: ViewStyle;
  footer?: React.ReactNode;
}) {
  const { colors } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();

  const innerStyle: ViewStyle = {
    width: '100%',
    maxWidth: contentMaxWidth,
    alignSelf: 'center',
    paddingHorizontal: horizontalPadding,
    paddingBottom: footer ? spacing.xl : spacing.xxxl,
  };

  return (
    <SafeAreaView edges={edges} style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {scroll ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={[innerStyle, contentStyle]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.flex, innerStyle, contentStyle]}>{children}</View>
        )}
        {footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function SectionHeader({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors, rowDir } = useAppTheme();

  return (
    <View style={[styles.sectionHeader, { flexDirection: rowDir }]}>
      <AppText variant="titleMedium" weight="bold">
        {title}
      </AppText>
      {actionLabel && onAction ? (
        <AppText
          variant="caption"
          weight="semiBold"
          color={colors.primary}
          onPress={onAction}
        >
          {actionLabel}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  sectionHeader: {
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xl,
    marginBottom: spacing.md,
  },
});
