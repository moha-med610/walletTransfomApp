import React from 'react';
import { Text, TextProps, TextStyle } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { fontSizes } from '../../theme/tokens';

export type TextVariant =
  | 'hero'
  | 'titleLarge'
  | 'titleMedium'
  | 'bodyLarge'
  | 'body'
  | 'caption'
  | 'micro';

export type TextWeight = 'regular' | 'medium' | 'semiBold' | 'bold';

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  weight?: TextWeight;
  color?: string;
  align?: 'auto' | 'left' | 'right' | 'center';
  numeric?: boolean;
}

const variantMetrics: Record<TextVariant, { fontSize: number; lineHeight: number; defaultWeight: TextWeight }> = {
  hero: { fontSize: fontSizes.heroAmount, lineHeight: 38, defaultWeight: 'bold' },
  titleLarge: { fontSize: fontSizes.titleLarge, lineHeight: 30, defaultWeight: 'bold' },
  titleMedium: { fontSize: fontSizes.titleMedium, lineHeight: 25, defaultWeight: 'semiBold' },
  bodyLarge: { fontSize: fontSizes.bodyLarge, lineHeight: 23, defaultWeight: 'medium' },
  body: { fontSize: fontSizes.body, lineHeight: 21, defaultWeight: 'regular' },
  caption: { fontSize: fontSizes.caption, lineHeight: 17, defaultWeight: 'medium' },
  micro: { fontSize: fontSizes.micro, lineHeight: 15, defaultWeight: 'semiBold' },
};

export function AppText({
  variant = 'body',
  weight,
  color,
  align,
  numeric,
  style,
  children,
  ...rest
}: AppTextProps) {
  const { colors, fonts, textAlign } = useAppTheme();
  const metric = variantMetrics[variant];
  const finalWeight = weight ?? metric.defaultWeight;

  const computed: TextStyle = {
    fontFamily: fonts[finalWeight],
    fontSize: metric.fontSize,
    lineHeight: metric.lineHeight,
    color: color ?? colors.textPrimary,
    textAlign: align === 'auto' || !align ? textAlign : align,
    fontVariant: numeric ? ['tabular-nums'] : undefined,
  };

  return (
    <Text
      ellipsizeMode={rest.ellipsizeMode ?? 'tail'}
      style={[computed, style]}
      {...rest}
    >
      {children}
    </Text>
  );
}
