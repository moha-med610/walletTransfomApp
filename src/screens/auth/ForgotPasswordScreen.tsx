import React, { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CheckCircle2, Mail } from 'lucide-react-native';
import { AuthStackParamList } from '../../navigation/types';
import { forgotPasswordSchema } from '../../domain/validation';
import { useAppTheme } from '../../theme/ThemeContext';
import { authService } from '../../services/authService';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { AppText } from '../../components/ui/AppText';
import { spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>;

export function ForgotPasswordScreen({ navigation }: Props) {
  const { colors, t } = useAppTheme();
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<{ email: string }>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (data: { email: string }) => {
    setSubmitting(true);
    try {
      const res = await authService.sendPasswordReset(data.email);
      if (!res.ok) {
        Alert.alert(t('error'), res.error ?? t('val_invalid_email'));
        return;
      }
      setSent(true);
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t('forgotPassword')}
        subtitle={t('forgotSubtitle')}
        onBack={() => navigation.goBack()}
      />

      <AppCard style={styles.card}>
        {sent ? (
          <>
            <CheckCircle2 size={44} color={colors.success} style={{ alignSelf: 'center' }} />
            <AppText variant="bodyLarge" align="center" weight="semiBold">
              {t('recoverySentMsg')}
            </AppText>
            <AppButton
              label={t('passwordRecovery')}
              onPress={() => navigation.navigate('PasswordRecovery')}
              fullWidth
            />
            <AppButton label={t('login')} variant="outline" onPress={() => navigation.navigate('Login')} fullWidth />
          </>
        ) : (
          <>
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
            <AppButton label={t('sendRecoveryLink')} onPress={handleSubmit(onSubmit)} loading={submitting} fullWidth size="lg" />
          </>
        )}
      </AppCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.lg,
    marginTop: spacing.md,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
    padding: spacing.xl,
  },
});
