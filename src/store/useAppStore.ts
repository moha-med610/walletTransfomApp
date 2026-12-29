import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { AppLanguage, ThemePreference } from '../domain/types';

interface AppPreferencesState {
  language: AppLanguage;
  themePreference: ThemePreference;
  pushNotifications: boolean;
  pendingAlerts: boolean;
  sessionReminders: boolean;
  biometricLock: boolean;
  setLanguage: (lang: AppLanguage) => void;
  setThemePreference: (pref: ThemePreference) => void;
  togglePref: (key: 'pushNotifications' | 'pendingAlerts' | 'sessionReminders' | 'biometricLock') => void;
}

export const useAppStore = create<AppPreferencesState>()(
  persist(
    (set) => ({
      language: 'ar',
      themePreference: 'light',
      pushNotifications: true,
      pendingAlerts: true,
      sessionReminders: true,
      biometricLock: false,
      setLanguage: (language) => set({ language }),
      setThemePreference: (themePreference) => set({ themePreference }),
      togglePref: (key) => set((state) => ({ [key]: !state[key] })),
    }),
    {
      name: 'tahweel-app-prefs-v1',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);
