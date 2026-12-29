import React, { useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { PermissionKey } from '../../domain/types';
import { ADMIN_DEFAULT_PERMISSIONS, EMPLOYEE_DEFAULT_PERMISSIONS } from '../../domain/permissions';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { AppText } from '../../components/ui/AppText';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { spacing } from '../../theme/tokens';
import { employeeService } from '../../services/employeeService';

type Props = NativeStackScreenProps<RootStackParamList, 'EmployeeForm'>;

const ALL_PERMS: PermissionKey[] = [
  'create_transactions',
  'edit_transactions',
  'cancel_transactions',
  'override_commission',
  'view_balances',
  'view_reports',
  'manage_wallets',
  'manage_sessions',
  'manage_commissions',
  'manage_employees',
];

export function EmployeeFormScreen({ navigation, route }: Props) {
  const { colors, t, rowDir } = useAppTheme();
  const employeeId = route.params?.employeeId;
  const existing = useFinanceStore((s) => s.users.find((u) => u.id === employeeId));
  const [fullName, setFullName] = useState(existing?.fullName ?? '');
  const [phone, setPhone] = useState(existing?.phone ?? '');
  const [email, setEmail] = useState(existing?.email ?? '');
  const [password, setPassword] = useState('');
  const [createdCredentials, setCreatedCredentials] = useState<{ email: string; password: string } | null>(null);
  const [role, setRole] = useState<'admin' | 'employee'>(
    existing?.role === 'admin' ? 'admin' : 'employee'
  );
  const [permissions, setPermissions] = useState<PermissionKey[]>(
    existing?.permissions ?? EMPLOYEE_DEFAULT_PERMISSIONS
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleRoleChange = (newRole: 'admin' | 'employee') => {
    setRole(newRole);
    setPermissions(
      newRole === 'admin' ? ADMIN_DEFAULT_PERMISSIONS : EMPLOYEE_DEFAULT_PERMISSIONS
    );
  };

  const togglePerm = (perm: PermissionKey) => {
    setPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const handleSave = async () => {
    if (fullName.trim().length < 2 || !email.includes('@')) {
      setError(t('val_required'));
      return;
    }
    if (!/^01[0125][0-9]{8}$/.test(phone.trim())) {
      setError(t('val_invalid_phone'));
      return;
    }
    if (!existing && (password.length < 8 || password.length > 128)) {
      setError(t('employeePasswordMinLength'));
      return;
    }
    setError('');

    setSaving(true);
    try {
      if (existing) {
        const result = await employeeService.update({
          memberId: existing.id,
          fullName,
          phone,
          role,
          permissions,
        });
        if (!result.ok) {
          setError(result.error ?? t('error'));
          return;
        }
        if (result.warning) Alert.alert(t('success'), result.warning);
        navigation.goBack();
      } else {
        const result = await employeeService.create({
          fullName,
          phone,
          email,
          password,
          role,
          permissions,
        });
        if (!result.ok) {
          setError(result.error ?? t('error'));
          return;
        }
        if (result.warning) Alert.alert(t('success'), result.warning);
        setCreatedCredentials({ email: email.trim().toLowerCase(), password });
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  if (createdCredentials) {
    return (
      <ScreenContainer>
        <ScreenHeader title={t('addEmployee')} onBack={() => navigation.goBack()} />
        <AppCard style={styles.card}>
          <AppText variant="titleMedium" weight="bold">
            {t('employeeCredentialsCreated')}
          </AppText>
          <AppText selectable>{createdCredentials.email}</AppText>
          <AppText selectable>{createdCredentials.password}</AppText>
          <AppText variant="caption" color={colors.warning}>
            {t('employeeCredentialsWarning')}
          </AppText>
          <AppButton
            label={t('employeeCredentialsDone')}
            onPress={() => navigation.goBack()}
            fullWidth
          />
        </AppCard>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      <ScreenHeader
        title={existing ? t('editEmployee') : t('addEmployee')}
        onBack={() => navigation.goBack()}
      />

      <AppCard style={styles.card}>
        <AppInput label={t('fullName')} value={fullName} onChangeText={setFullName} requiredBadge />
        <AppInput label={t('phoneNumber')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" requiredBadge />
        <AppInput
          label={t('email')}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          requiredBadge={!existing}
          editable={!existing}
        />
        {!existing ? (
          <AppInput
            label={t('initialEmployeePassword')}
            value={password}
            onChangeText={setPassword}
            maxLength={128}
            secureTextEntry
            requiredBadge
          />
        ) : null}

        {existing?.role !== 'owner' ? (
          <View style={styles.fieldBlock}>
            <AppText variant="caption" weight="semiBold" color={colors.textSecondary}>
              {t('role')}
            </AppText>
            <SegmentedControl
              value={role}
              onChange={handleRoleChange}
              options={[
                { value: 'employee', label: t('role_employee') },
                { value: 'admin', label: t('role_admin') },
              ]}
            />
          </View>
        ) : null}

        {error ? (
          <AppText variant="caption" color={colors.danger}>
            {error}
          </AppText>
        ) : null}
      </AppCard>

      <AppCard style={[styles.card, { marginTop: spacing.md }]}>
        <AppText variant="titleMedium" weight="bold">
          {t('permissions')}
        </AppText>
        {ALL_PERMS.map((perm) => (
          <View key={perm} style={[styles.permRow, { flexDirection: rowDir, borderBottomColor: colors.divider }]}>
            <AppText variant="body" style={styles.flex1}>
              {t(`perm_${perm}` as any)}
            </AppText>
            <Switch
              value={permissions.includes(perm)}
              onValueChange={() => togglePerm(perm)}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>
        ))}
      </AppCard>

      <AppButton label={t('save')} onPress={handleSave} loading={saving} fullWidth size="lg" style={styles.saveBtn} />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  fieldBlock: { gap: spacing.sm },
  permRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  saveBtn: { marginTop: spacing.lg },
  flex1: { flex: 1 },
});
