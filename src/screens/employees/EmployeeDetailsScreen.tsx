import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Edit3, KeyRound, Power } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { getInitials } from '../../utils/format';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppButton } from '../../components/ui/AppButton';
import { Badge } from '../../components/ui/Badge';
import { spacing } from '../../theme/tokens';
import { employeeService } from '../../services/employeeService';

type Props = NativeStackScreenProps<RootStackParamList, 'EmployeeDetails'>;

export function EmployeeDetailsScreen({ navigation, route }: Props) {
  const { colors, t, rowDir } = useAppTheme();
  const emp = useFinanceStore((s) => s.users.find((u) => u.id === route.params.employeeId));
  const currentUserId = useFinanceStore((s) => s.currentUserId);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const setActive = async (isActive: boolean) => {
    if (!emp || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      const result = await employeeService.setActive(emp.id, isActive);
      if (!result.ok || result.warning) {
        Alert.alert(result.ok ? t('success') : t('error'), result.warning ?? result.error ?? t('error'));
      }
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const confirmStatusChange = () => {
    if (!emp || updatingStatus) return;
    const isActive = !emp.isActive;
    const action = isActive ? 'reactivateEmployee' : 'suspendEmployee';
    Alert.alert(
      t(action),
      t(isActive ? 'confirmEmployeeReactivate' : 'confirmEmployeeSuspend'),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t(action),
          style: isActive ? 'default' : 'destructive',
          onPress: () => void setActive(isActive),
        },
      ]
    );
  };

  if (!emp) {
    return (
      <ScreenContainer>
        <ScreenHeader title={t('employeeDetails')} onBack={() => navigation.goBack()} />
        <AppText>{t('noData')}</AppText>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      <ScreenHeader title={t('employeeDetails')} onBack={() => navigation.goBack()} />

      <AppCard style={styles.profileCard}>
        <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
          <AppText variant="titleLarge" color={colors.primary} align="center">
            {getInitials(emp.fullName)}
          </AppText>
        </View>
        <AppText variant="titleLarge" align="center">
          {emp.fullName}
        </AppText>
        <AppText variant="body" color={colors.textSecondary} align="center">
          {t(`role_${emp.role}` as any)} • {emp.email}
        </AppText>
        <AppText variant="caption" color={colors.textMuted} align="center">
          {emp.phone}
        </AppText>
        <View style={{ alignSelf: 'center', marginTop: spacing.xs }}>
          <Badge
            label={emp.isActive ? t('active') : t('employeeSuspended')}
            tone={emp.isActive ? 'success' : 'neutral'}
          />
        </View>
      </AppCard>

      {emp.role !== 'owner' && emp.id !== currentUserId ? (
        <View style={styles.actions}>
          <AppButton
            label={t('edit')}
            variant="outline"
            leftIcon={<Edit3 size={16} color={colors.textPrimary} />}
            onPress={() => navigation.navigate('EmployeeForm', { employeeId: emp.id })}
            fullWidth
          />
          <AppButton
            label={t('resetPassword')}
            variant="secondary"
            leftIcon={<KeyRound size={16} color={colors.primary} />}
            onPress={() => navigation.navigate('ResetEmployeePassword', { employeeId: emp.id })}
            fullWidth
          />
          <View style={[styles.row, { flexDirection: rowDir }]}>
            <AppButton
              label={emp.isActive ? t('suspendEmployee') : t('reactivateEmployee')}
              variant="outline"
              leftIcon={<Power size={16} color={colors.warning} />}
              onPress={confirmStatusChange}
              loading={updatingStatus}
              style={styles.flex1}
            />
          </View>
        </View>
      ) : null}

      <AppCard style={styles.permsCard}>
        <AppText variant="titleMedium" weight="bold">
          {t('permissions')}
        </AppText>
        <View style={[styles.badgeWrap, { flexDirection: rowDir }]}>
          {emp.permissions.map((perm) => (
            <Badge key={perm} label={t(`perm_${perm}` as any)} tone="primary" />
          ))}
        </View>
      </AppCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  profileCard: { alignItems: 'center', gap: 4, padding: spacing.xl },
  avatar: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  actions: { gap: spacing.sm, marginTop: spacing.md },
  row: { gap: spacing.md },
  permsCard: { marginTop: spacing.md, gap: spacing.md },
  badgeWrap: { flexWrap: 'wrap', gap: spacing.sm },
  flex1: { flex: 1 },
});
