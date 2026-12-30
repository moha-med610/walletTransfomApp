import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Building2, Globe, Lock, Mail, Moon, Sun, User, Wallet } from 'lucide-react-native';
import { AuthStackParamList } from '../../navigation/types';
import { loginSchema } from '../../domain/validation';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { authService } from '../../services/authService';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { AppText } from '../../components/ui/AppText';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { AppCard } from '../../components/ui/AppCard';
import { radii, spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

interface LoginForm {
  email: string;
  password: string;
}

export function LoginScreen({ navigation }: Props) {
  const { colors, t, isDark, language, rowDir } = useAppTheme();
  const setLanguage = useAppStore((s) => s.setLanguage);
  const setThemePreference = useAppStore((s) => s.setThemePreference);
  const [submitting, setSubmitting] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (data: LoginForm) => {
    setSubmitting(true);
    const res = await authService.signIn(data.email, data.password);
    setSubmitting(false);
    if (!res.ok) {
      Alert.alert(t('error'), res.error ?? t('val_invalid_email'));
    }
  };

  return (
    <ScreenContainer contentStyle={styles.container}>
      {/* Top Language & Theme Quick Switch */}
      <View style={[styles.topBar, { flexDirection: rowDir }]}>
        <Pressable
          onPress={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
          style={[styles.pillBtn, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: rowDir }]}
        >
          <Globe size={15} color={colors.primary} />
          <AppText variant="caption" weight="semiBold">
            {language === 'ar' ? 'EN' : 'عربي'}
          </AppText>
        </Pressable>
        <Pressable
          onPress={() => setThemePreference(isDark ? 'light' : 'dark')}
          style={[styles.pillBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          {isDark ? <Sun size={16} color={colors.warning} /> : <Moon size={16} color={colors.textSecondary} />}
        </Pressable>
      </View>

      {/* Brand Identity */}
      <View style={styles.brandBlock}>
        <View style={[styles.logoBox, { backgroundColor: colors.primary }]}>
          <Wallet size={30} color="#FFFFFF" strokeWidth={2} />
        </View>
        <AppText variant="titleLarge" align="center">
          {t('appName')}
        </AppText>
        <AppText variant="body" color={colors.textSecondary} align="center" style={styles.subtitle}>
          {t('loginSubtitle')}
        </AppText>
      </View>

      {/* Form Card */}
      <AppCard style={styles.formCard}>
        <Controller
          control={control}
          name="email"
          render={({ field: { onChange, value } }) => (
            <AppInput
              label={t('email')}
              value={value}
              onChangeText={onChange}
              keyboardType="email-address"
              autoCapitalize="none"
              leftIcon={<Mail size={18} color={colors.textMuted} />}
              error={errors.email ? t(`val_${errors.email.message}` as any) : undefined}
            />
          )}
        />

        <Controller
          control={control}
          name="password"
          render={({ field: { onChange, value } }) => (
            <AppInput
              label={t('password')}
              value={value}
              onChangeText={onChange}
              secureTextEntry
              leftIcon={<Lock size={18} color={colors.textMuted} />}
              error={errors.password ? t(`val_${errors.password.message}` as any) : undefined}
            />
          )}
        />

        <Pressable onPress={() => navigation.navigate('ForgotPassword')} style={styles.forgotWrap}>
          <AppText variant="caption" weight="semiBold" color={colors.primary}>
            {t('forgotPassword')}
          </AppText>
        </Pressable>

        <AppButton
          label={t('login')}
          onPress={handleSubmit(onSubmit)}
          loading={submitting}
          fullWidth
          size="lg"
        />

      //   <AppText variant="caption" color={colors.textMuted} align="center" style={styles.demoNote}>
      //     {t('demoHint')}
      //   </AppText>
      // </AppCard>

      {/* Registration Choices */}
      <View style={styles.registerBlock}>
        <AppText variant="caption" color={colors.textSecondary} align="center">
          {t('dontHaveAccount')}
        </AppText>
        <View style={[styles.regRow, { flexDirection: rowDir }]}>
          <AppButton
            label={t('registerCompany')}
            variant="secondary"
            leftIcon={<Building2 size={16} color={colors.primary} />}
            onPress={() => navigation.navigate('RegisterCompany')}
            style={styles.flex1}
          />
          <AppButton
            label={t('registerIndividual')}
            variant="outline"
            leftIcon={<User size={16} color={colors.textPrimary} />}
            onPress={() => navigation.navigate('RegisterIndividual')}
            style={styles.flex1}
          />
        </View>
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingTop: spacing.md,
    justifyContent: 'center',
    flexGrow: 1,
  },
  topBar: {
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xxl,
  },
  pillBtn: {
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  brandBlock: {
    alignItems: 'center',
    marginBottom: spacing.xxl,
    gap: spacing.sm,
  },
  logoBox: {
    width: 64,
    height: 64,
    borderRadius: radii.xl,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  subtitle: {
    maxWidth: 320,
  },
  formCard: {
    gap: spacing.lg,
    padding: spacing.xl,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  forgotWrap: {
    alignSelf: 'flex-end',
    marginTop: -spacing.sm,
  },
  demoNote: {
    marginTop: -spacing.xs,
  },
  registerBlock: {
    marginTop: spacing.xxl,
    gap: spacing.md,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  regRow: {
    gap: spacing.md,
  },
  flex1: { flex: 1 },
});
