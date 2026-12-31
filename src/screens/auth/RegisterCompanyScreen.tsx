import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Building2, Lock, Mail, Phone, User } from 'lucide-react-native';
import { AuthStackParamList } from '../../navigation/types';
import { registerCompanySchema } from '../../domain/validation';
import { useAppTheme } from '../../theme/ThemeContext';
import { authService } from '../../services/authService';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<AuthStackParamList, 'RegisterCompany'>;

interface FormValues {
  companyName: string;
  ownerName: string;
  phone: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export function RegisterCompanyScreen({ navigation }: Props) {
  const { colors, t } = useAppTheme();
  const [submitting, setSubmitting] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(registerCompanySchema),
    defaultValues: {
      companyName: '',
      ownerName: '',
      phone: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
  });

  const onSubmit = async (data: FormValues) => {
    setSubmitting(true);
    try {
      const res = await authService.registerCompany({
        companyName: data.companyName,
        ownerName: data.ownerName,
        phone: data.phone,
        email: data.email,
        password: data.password,
      });
      if (!res.ok) {
        Alert.alert(t('error'), res.error ?? t('val_required'));
      }
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t('registerCompany')}
        subtitle={t('companyRegSubtitle')}
        onBack={() => navigation.goBack()}
      />

      <AppCard style={styles.card}>
        <Controller
          control={control}
          name="companyName"
          render={({ field: { onChange, value } }) => (
            <AppInput
              label={t('companyName')}
              value={value}
              onChangeText={onChange}
              leftIcon={<Building2 size={18} color={colors.textMuted} />}
              error={errors.companyName ? t(`val_${errors.companyName.message}` as any) : undefined}
            />
          )}
        />
        <Controller
          control={control}
          name="ownerName"
          render={({ field: { onChange, value } }) => (
            <AppInput
              label={t('ownerName')}
              value={value}
              onChangeText={onChange}
              leftIcon={<User size={18} color={colors.textMuted} />}
              error={errors.ownerName ? t(`val_${errors.ownerName.message}` as any) : undefined}
            />
          )}
        />
        <Controller
          control={control}
          name="phone"
          render={({ field: { onChange, value } }) => (
            <AppInput
              label={t('phoneNumber')}
              value={value}
              onChangeText={onChange}
              keyboardType="phone-pad"
              placeholder="010xxxxxxxx"
              leftIcon={<Phone size={18} color={colors.textMuted} />}
              error={errors.phone ? t(`val_${errors.phone.message}` as any) : undefined}
            />
          )}
        />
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
        <Controller
          control={control}
          name="confirmPassword"
          render={({ field: { onChange, value } }) => (
            <AppInput
              label={t('confirmPassword')}
              value={value}
              onChangeText={onChange}
              secureTextEntry
              leftIcon={<Lock size={18} color={colors.textMuted} />}
              error={errors.confirmPassword ? t(`val_${errors.confirmPassword.message}` as any) : undefined}
            />
          )}
        />

        <View style={styles.actions}>
          <AppButton label={t('createAccount')} onPress={handleSubmit(onSubmit)} loading={submitting} fullWidth size="lg" />
          <AppButton
            label={t('alreadyHaveAccount') + ' ' + t('login')}
            variant="ghost"
            onPress={() => navigation.navigate('Login')}
          />
        </View>
      </AppCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.lg,
    marginTop: spacing.md,
    maxWidth: 500,
    width: '100%',
    alignSelf: 'center',
  },
  actions: {
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
});
