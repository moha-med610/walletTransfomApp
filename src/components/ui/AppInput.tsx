import React, { useState } from 'react';
import { StyleSheet, TextInput, TextInputProps, View, ViewStyle } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing } from '../../theme/tokens';
import { AppText } from './AppText';

export interface AppInputProps extends TextInputProps {
  label?: string;
  helperText?: string;
  error?: string;
  requiredBadge?: boolean;
  optionalBadge?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  containerStyle?: ViewStyle;
}

export function AppInput({
  label,
  helperText,
  error,
  requiredBadge,
  optionalBadge,
  leftIcon,
  rightIcon,
  containerStyle,
  style,
  editable = true,
  ...rest
}: AppInputProps) {
  const { colors, fonts, rowDir, textAlign, t } = useAppTheme();
  const [focused, setFocused] = useState(false);

  const borderColor = error
    ? colors.danger
    : focused
      ? colors.primary
      : colors.border;

  return (
    <View style={[styles.wrapper, containerStyle]}>
      {label ? (
        <View style={[styles.labelRow, { flexDirection: rowDir }]}>
          <AppText variant="caption" weight="semiBold" color={colors.textSecondary}>
            {label}
          </AppText>
          {requiredBadge ? (
            <AppText variant="micro" color={colors.danger}>
              * {t('required')}
            </AppText>
          ) : null}
          {optionalBadge ? (
            <AppText variant="micro" color={colors.textMuted}>
              {t('optional')}
            </AppText>
          ) : null}
        </View>
      ) : null}

      <View
        style={[
          styles.inputBox,
          {
            flexDirection: rowDir,
            backgroundColor: editable ? colors.surface : colors.surfaceElevated,
            borderColor,
          },
        ]}
      >
        {leftIcon ? <View style={styles.iconSlot}>{leftIcon}</View> : null}
        <TextInput
          editable={editable}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          placeholderTextColor={colors.textMuted}
          style={[
            styles.input,
            {
              color: colors.textPrimary,
              fontFamily: fonts.regular,
              textAlign,
            },
            style,
          ]}
          {...rest}
        />
        {rightIcon ? <View style={styles.iconSlot}>{rightIcon}</View> : null}
      </View>

      {error ? (
        <AppText variant="caption" color={colors.danger} style={styles.meta}>
          {error}
        </AppText>
      ) : helperText ? (
        <AppText variant="caption" color={colors.textMuted} style={styles.meta}>
          {helperText}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    gap: 6,
  },
  labelRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  inputBox: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    fontSize: 15,
    paddingVertical: spacing.sm,
  },
  meta: {
    marginTop: 1,
  },
});
