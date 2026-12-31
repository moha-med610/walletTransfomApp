import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, ViewStyle } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing } from '../../theme/tokens';
import { AppText } from './AppText';

export interface AppButtonProps {
  label: string;
  onPress: () => void | Promise<unknown>;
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
  const [pressing, setPressing] = useState(false);
  const pressingRef = useRef(false);

  const isLoading = loading || pressing;
  const isDisabled = disabled || isLoading;

  const handlePress = async () => {
    if (isDisabled || pressingRef.current) return;

    const result = onPress();
    if (!result || typeof result.then !== 'function') return;

    pressingRef.current = true;
    setPressing(true);
    try {
      await result;
    } finally {
      pressingRef.current = false;
      setPressing(false);
    }
  };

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
      onPress={handlePress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: isLoading }}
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
      <View style={[styles.content, { flexDirection: rowDir }]}>
        {isLoading ? <ActivityIndicator size="small" color={textColorMap[variant]} /> : leftIcon}
        <AppText
          variant={size === 'sm' ? 'caption' : 'bodyLarge'}
          weight="semiBold"
          color={textColorMap[variant]}
          align="center"
          numberOfLines={1}
        >
          {label}
        </AppText>
        {isLoading ? null : rightIcon}
      </View>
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
