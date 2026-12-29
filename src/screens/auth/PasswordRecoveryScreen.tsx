import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CheckCircle2, Lock } from 'lucide-react-native';
import { AuthStackParamList } from '../../navigation/types';
import { resetPasswordSchema } from '../../domain/validation';
import { useAppTheme } from '../../theme/ThemeContext';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { AppText } from '../../components/ui/AppText';
import { spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<AuthStackParamList, 'PasswordRecovery'>;

export function PasswordRecoveryScreen({ navigation }: Props) {
  const { colors, t } = useAppTheme();
  const [done, setDone] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<{ newPassword: string; confirmPassword: string }>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t('passwordRecovery')}
        subtitle={t('recoverySubtitle')}
        onBack={() => navigation.goBack()}
      />

      <AppCard style={styles.card}>
        {done ? (
          <>
            <CheckCircle2 size={44} color={colors.success} style={{ alignSelf: 'center' }} />
            <AppText variant="bodyLarge" align="center" weight="semiBold">
              {t('success')}
            </AppText>
            <AppButton label={t('login')} onPress={() => navigation.navigate('Login')} fullWidth />
          </>
        ) : (
          <>
            <Controller
              control={control}
              name="newPassword"
              render={({ field: { onChange, value } }) => (
                <AppInput
                  label={t('newPassword')}
                  value={value}
                  onChangeText={onChange}
                  secureTextEntry
                  leftIcon={<Lock size={18} color={colors.textMuted} />}
                  error={errors.newPassword ? t(`val_${errors.newPassword.message}` as any) : undefined}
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
            <AppButton label={t('save')} onPress={handleSubmit(() => setDone(true))} fullWidth size="lg" />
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
