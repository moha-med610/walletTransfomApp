import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Plus, UserCheck } from 'lucide-react-native';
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

type Props = NativeStackScreenProps<RootStackParamList, 'EmployeesList'>;

export function EmployeesListScreen({ navigation }: Props) {
  const { colors, t, rowDir } = useAppTheme();
  const users = useFinanceStore((s) => s.users);

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t('employees')}
        onBack={() => navigation.goBack()}
        rightAction={
          <AppButton
            label={t('add')}
            size="sm"
            leftIcon={<Plus size={16} color="#FFFFFF" />}
            onPress={() => navigation.navigate('EmployeeForm', {})}
          />
        }
      />

      <View style={styles.list}>
        {users.map((u) => (
          <Pressable
            key={u.id}
            onPress={() => navigation.navigate('EmployeeDetails', { employeeId: u.id })}
          >
            <AppCard style={{ opacity: u.isActive ? 1 : 0.65 }}>
              <View style={[styles.row, { flexDirection: rowDir }]}>
                <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
                  <AppText variant="body" weight="bold" color={colors.primary} align="center">
                    {getInitials(u.fullName)}
                  </AppText>
                </View>
                <View style={styles.flex1}>
                  <View style={[styles.topLine, { flexDirection: rowDir }]}>
                    <AppText variant="bodyLarge" weight="bold" numberOfLines={1} style={styles.flex1}>
                      {u.fullName}
                    </AppText>
                    <Badge
                      label={u.isActive ? t('active') : t('employeeSuspended')}
                      tone={u.isActive ? 'success' : 'neutral'}
                    />
                  </View>
                  <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
                    {t(`role_${u.role}` as any)} • {u.phone}
                  </AppText>
                  <View style={[styles.permMeta, { flexDirection: rowDir }]}>
                    <UserCheck size={12} color={colors.primary} />
                    <AppText variant="micro" color={colors.primary}>
                      {u.permissions.length} {t('permissions')}
                    </AppText>
                  </View>
                </View>
              </View>
            </AppCard>
          </Pressable>
        ))}
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md, marginTop: spacing.xs },
  row: { gap: spacing.md, alignItems: 'center' },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topLine: { alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  permMeta: { alignItems: 'center', gap: 4, marginTop: 4 },
  flex1: { flex: 1, minWidth: 0 },
});
