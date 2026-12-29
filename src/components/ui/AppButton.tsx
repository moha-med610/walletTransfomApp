import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, ViewStyle } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing } from '../../theme/tokens';
import { AppText } from './AppText';

export interface AppButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
  style?: ViewStyle;
}

export function AppButton({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  leftIcon,
  rightIcon,
  fullWidth = false,
  style,
}: AppButtonProps) {
  const { colors, rowDir } = useAppTheme();

  const isDisabled = disabled || loading;

  const bgMap = {
    primary: colors.primary,
    secondary: colors.primarySoft,
    outline: 'transparent',
    danger: colors.danger,
    ghost: 'transparent',
  };

  const textColorMap = {
    primary: colors.onPrimary,
    secondary: colors.primary,
    outline: colors.textPrimary,
    danger: '#FFFFFF',
    ghost: colors.primary,
  };

  const borderColorMap = {
    primary: colors.primary,
    secondary: colors.primarySoft,
    outline: colors.border,
    danger: colors.danger,
    ghost: 'transparent',
  };

  const heightMap = { sm: 38, md: 48, lg: 54 };
  const padXMap = { sm: spacing.md, md: spacing.xl, lg: spacing.xxl };

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={[
        styles.base,
        {
          backgroundColor: bgMap[variant],
          borderColor: borderColorMap[variant],
          borderWidth: variant === 'outline' ? 1 : 0,
          minHeight: heightMap[size],
          paddingHorizontal: padXMap[size],
          opacity: isDisabled ? 0.55 : 1,
          alignSelf: fullWidth ? 'stretch' : 'auto',
          flexDirection: rowDir,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColorMap[variant]} />
      ) : (
        <View style={[styles.content, { flexDirection: rowDir }]}>
          {leftIcon}
          <AppText
            variant={size === 'sm' ? 'caption' : 'bodyLarge'}
            weight="semiBold"
            color={textColorMap[variant]}
            align="center"
            numberOfLines={1}
          >
            {label}
          </AppText>
          {rightIcon}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
});
