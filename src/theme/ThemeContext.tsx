import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { ColorPalette, darkPalette, lightPalette } from './colors';
import { fontFamilies } from './tokens';
import { useAppStore } from '../store/useAppStore';
import { AppLanguage } from '../domain/types';
import { translations, TranslationKey } from '../i18n/translations';

interface ThemeContextValue {
  colors: ColorPalette;
  isDark: boolean;
  language: AppLanguage;
  isRTL: boolean;
  fonts: typeof fontFamilies.en | typeof fontFamilies.ar;
  t: (key: TranslationKey) => string;
  rowDir: 'row' | 'row-reverse';
  textAlign: 'left' | 'right';
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function AppThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const themePreference = useAppStore((s) => s.themePreference);
  const language = useAppStore((s) => s.language);

  const value = useMemo<ThemeContextValue>(() => {
    const isDark =
      themePreference === 'dark'
        ? true
        : themePreference === 'light'
          ? false
          : systemScheme === 'dark';

    const isRTL = language === 'ar';
    const colors = isDark ? darkPalette : lightPalette;
    const fonts = isRTL ? fontFamilies.ar : fontFamilies.en;
    const dict = translations[language];

    return {
      colors,
      isDark,
      language,
      isRTL,
      fonts,
      t: (key: TranslationKey) => dict[key] ?? translations.en[key] ?? key,
      rowDir: isRTL ? 'row-reverse' : 'row',
      textAlign: isRTL ? 'right' : 'left',
    };
  }, [systemScheme, themePreference, language]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useAppTheme must be used inside AppThemeProvider');
  }
  return ctx;
}
