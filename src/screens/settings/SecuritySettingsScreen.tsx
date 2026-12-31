import React from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'SecuritySettings'>;

export function SecuritySettingsScreen({ navigation }: Props) {
  const { colors, t, rowDir } = useAppTheme();
  const pushNotifications = useAppStore((s) => s.pushNotifications);
  const pendingAlerts = useAppStore((s) => s.pendingAlerts);
  const sessionReminders = useAppStore((s) => s.sessionReminders);
  const biometricLock = useAppStore((s) => s.biometricLock);
  const togglePref = useAppStore((s) => s.togglePref);

  const items = [
    { key: 'pushNotifications' as const, label: t('pushNotifications'), val: pushNotifications },
    { key: 'pendingAlerts' as const, label: t('outstandingAlerts'), val: pendingAlerts },
    { key: 'sessionReminders' as const, label: t('sessionReminders'), val: sessionReminders },
    { key: 'biometricLock' as const, label: t('biometricLock'), val: biometricLock },
  ];

  return (
    <ScreenContainer>
      <ScreenHeader title={t('securitySettings')} onBack={() => navigation.goBack()} />
      <AppCard style={styles.card}>
        {items.map((item, idx) => (
          <View
            key={item.key}
            style={[
              styles.row,
              {
                flexDirection: rowDir,
                borderBottomColor: colors.divider,
                borderBottomWidth: idx === items.length - 1 ? 0 : 1,
              },
            ]}
          >
            <AppText variant="body" weight="semiBold" style={{ flex: 1 }}>
              {item.label}
            </AppText>
            <Switch
              value={item.val}
              onValueChange={() => togglePref(item.key)}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>
        ))}
      </AppCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.xs },
  row: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
});
