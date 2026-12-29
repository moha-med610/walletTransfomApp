import React from 'react';
import { StyleProp, StyleSheet, View, ViewProps, ViewStyle } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { elevation, radii, spacing } from '../../theme/tokens';

export interface AppCardProps extends ViewProps {
  padded?: boolean;
  elevated?: boolean;
  tone?: 'surface' | 'soft' | 'primary' | 'warning' | 'danger' | 'success';
  style?: StyleProp<ViewStyle>;
}

export function AppCard({
  padded = true,
  elevated = false,
  tone = 'surface',
  style,
  children,
  ...rest
}: AppCardProps) {
  const { colors, isDark } = useAppTheme();

  const bgMap = {
    surface: elevated ? colors.surfaceElevated : colors.surface,
    soft: colors.primarySoft,
    primary: colors.primary,
    warning: colors.warningSoft,
    danger: colors.dangerSoft,
    success: colors.successSoft,
  };

  const borderMap = {
    surface: colors.border,
    soft: isDark ? '#244A3A' : '#CBE6D9',
    primary: colors.primaryDark,
    warning: isDark ? '#54401B' : '#F2D9A6',
    danger: isDark ? '#5B2B2B' : '#F2C0C0',
    success: isDark ? '#1F4B38' : '#BCE5D1',
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: bgMap[tone],
          borderColor: borderMap[tone],
          padding: padded ? spacing.lg : 0,
        },
        !isDark && tone === 'surface' ? elevation.card : undefined,
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
});
