export interface ColorPalette {
  // Brand (Solid Only — No Gradients Anywhere)
  primary: string;
  primaryDark: string;
  primarySoft: string;
  onPrimary: string;

  // Semantic
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;

  // Neutrals
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  divider: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  overlay: string;
  tabBarBackground: string;
}

export const BRAND_COLORS = {
  primary: '#16865B',
  primaryDark: '#0F6B49',
  success: '#16A36A',
  warning: '#E5A23B',
  danger: '#D94B4B',
  info: '#2B6CB0',
} as const;

export const lightPalette: ColorPalette = {
  primary: BRAND_COLORS.primary,
  primaryDark: BRAND_COLORS.primaryDark,
  primarySoft: '#E6F4EE',
  onPrimary: '#FFFFFF',

  success: BRAND_COLORS.success,
  successSoft: '#E6F6EE',
  warning: BRAND_COLORS.warning,
  warningSoft: '#FDF4E3',
  danger: BRAND_COLORS.danger,
  dangerSoft: '#FCEAEA',
  info: BRAND_COLORS.info,
  infoSoft: '#EBF3FB',

  background: '#F5F8F6',
  surface: '#FFFFFF',
  surfaceElevated: '#EDF2EF',
  border: '#DCE5DF',
  divider: '#E6EDE9',
  textPrimary: '#111A15',
  textSecondary: '#4E5E55',
  textMuted: '#78887F',
  overlay: 'rgba(16, 23, 19, 0.48)',
  tabBarBackground: '#FFFFFF',
};

export const darkPalette: ColorPalette = {
  primary: BRAND_COLORS.primary,
  primaryDark: BRAND_COLORS.primaryDark,
  primarySoft: '#163529',
  onPrimary: '#FFFFFF',

  success: BRAND_COLORS.success,
  successSoft: '#143326',
  warning: BRAND_COLORS.warning,
  warningSoft: '#352A14',
  danger: BRAND_COLORS.danger,
  dangerSoft: '#361C1C',
  info: '#5A9BE0',
  infoSoft: '#182A3D',

  background: '#101713',
  surface: '#1B2520',
  surfaceElevated: '#233029',
  border: '#2C3B33',
  divider: '#25332B',
  textPrimary: '#F1F6F3',
  textSecondary: '#A8B7AE',
  textMuted: '#728379',
  overlay: 'rgba(0, 0, 0, 0.65)',
  tabBarBackground: '#151E19',
};
