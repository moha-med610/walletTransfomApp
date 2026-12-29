import React, { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CheckCircle2, KeyRound } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppButton } from '../../components/ui/AppButton';
import { spacing } from '../../theme/tokens';
import { authService } from '../../services/authService';

type Props = NativeStackScreenProps<RootStackParamList, 'ResetEmployeePassword'>;

export function ResetEmployeePasswordScreen({ navigation, route }: Props) {
  const { colors, t } = useAppTheme();
  const emp = useFinanceStore((s) => s.users.find((u) => u.id === route.params.employeeId));
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);

  const sendRecoveryLink = async () => {
    if (!emp) {
      Alert.alert(t('error'), t('noData'));
      return;
    }
    setSending(true);
    try {
      const result = await authService.sendPasswordReset(emp.email);
      if (!result.ok) {
        Alert.alert(t('error'), result.error ?? t('error'));
        return;
      }
      setSent(true);
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    } finally {
      setSending(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader title={t('resetPassword')} onBack={() => navigation.goBack()} />

      <AppCard style={styles.card}>
        {sent ? (
          <>
            <CheckCircle2 size={44} color={colors.success} style={{ alignSelf: 'center' }} />
            <AppText variant="bodyLarge" weight="semiBold" align="center">
              {t('resetPasswordSent')}
            </AppText>
            <AppButton label={t('ok')} onPress={() => navigation.goBack()} fullWidth />
          </>
        ) : (
          <>
            <KeyRound size={40} color={colors.primary} style={{ alignSelf: 'center' }} />
            <AppText variant="bodyLarge" weight="bold" align="center">
              {emp?.fullName}
            </AppText>
            <AppText variant="body" color={colors.textSecondary} align="center">
              {emp?.email}
            </AppText>
            <AppButton
              label={t('sendRecoveryLink')}
              onPress={() => void sendRecoveryLink()}
              loading={sending}
              fullWidth
              size="lg"
            />
          </>
        )}
      </AppCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.lg, padding: spacing.xl, marginTop: spacing.md },
});
