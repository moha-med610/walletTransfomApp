import React from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Building2,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Globe,
  LogOut,
  Percent,
  Shield,
  SunMoon,
  User,
  Users,
  Wallet,
} from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { useFinanceStore } from '../../store/useFinanceStore';
import { authService } from '../../services/authService';
import { getInitials } from '../../utils/format';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { Badge } from '../../components/ui/Badge';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { AppButton } from '../../components/ui/AppButton';
import { radii, spacing } from '../../theme/tokens';

export function SettingsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors, t, language, isRTL, rowDir } = useAppTheme();
  const setLanguage = useAppStore((s) => s.setLanguage);
  const themePreference = useAppStore((s) => s.themePreference);
  const setThemePreference = useAppStore((s) => s.setThemePreference);

  const currentUser = useFinanceStore((s) => s.getCurrentUser());
  const company = useFinanceStore((s) => s.company);
  const hasPermission = useFinanceStore((s) => s.hasPermission);

  const ChevronIcon = isRTL ? ChevronLeft : ChevronRight;
  const handleLogout = async () => {
    try {
      await authService.signOut();
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader title={t('settingsTitle')} />

      {/* User Card */}
      <AppCard style={styles.profileCard}>
        <View style={[styles.profileRow, { flexDirection: rowDir }]}>
          <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
            <AppText variant="titleMedium" weight="bold" color={colors.primary} align="center">
              {getInitials(currentUser.fullName)}
            </AppText>
          </View>
          <View style={styles.flex1}>
            <AppText variant="titleMedium" weight="bold" numberOfLines={1}>
              {currentUser.fullName}
            </AppText>
            <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
              {company.name}
            </AppText>
            <View style={{ marginTop: 4 }}>
              <Badge label={t(`role_${currentUser.role}` as any)} tone="primary" />
            </View>
          </View>
        </View>
      </AppCard>

      {/* Account & Company */}
      <AppCard padded={false} style={styles.menuCard}>
        <SettingsRow
          icon={<User size={18} color={colors.primary} />}
          label={t('personalInfo')}
          onPress={() => navigation.navigate('ProfileEdit')}
          rowDir={rowDir}
          ChevronIcon={ChevronIcon}
        />
        {hasPermission('manage_employees') ? (
          <SettingsRow
            icon={<Building2 size={18} color={colors.primary} />}
            label={t('companyInfo')}
            onPress={() => navigation.navigate('CompanyInfo')}
            rowDir={rowDir}
            ChevronIcon={ChevronIcon}
          />
        ) : null}
        {hasPermission('manage_employees') ? (
          <SettingsRow
            icon={<Users size={18} color={colors.primary} />}
            label={t('employees')}
            onPress={() => navigation.navigate('EmployeesList')}
            rowDir={rowDir}
            ChevronIcon={ChevronIcon}
          />
        ) : null}
        <SettingsRow
          icon={<CalendarCheck2 size={18} color={colors.primary} />}
          label={t('financialSession')}
          onPress={() => navigation.navigate('FinancialSession')}
          rowDir={rowDir}
          ChevronIcon={ChevronIcon}
        />
        {hasPermission('manage_wallets') ? (
          <SettingsRow
            icon={<Wallet size={18} color={colors.primary} />}
            label={t('walletsTitle')}
            onPress={() => navigation.navigate('MainTabs', { screen: 'WalletsTab' } as any)}
            rowDir={rowDir}
            ChevronIcon={ChevronIcon}
          />
        ) : null}
        {hasPermission('manage_commissions') ? (
          <SettingsRow
            icon={<Percent size={18} color={colors.primary} />}
            label={t('commissionSettings')}
            onPress={() => navigation.navigate('CommissionSettings')}
            rowDir={rowDir}
            ChevronIcon={ChevronIcon}
          />
        ) : null}
        <SettingsRow
          icon={<Shield size={18} color={colors.primary} />}
          label={t('securitySettings')}
          onPress={() => navigation.navigate('SecuritySettings')}
          rowDir={rowDir}
          ChevronIcon={ChevronIcon}
          isLast
        />
      </AppCard>

      {/* Language */}
      <AppCard style={styles.card}>
        <View style={[styles.sectionLabelRow, { flexDirection: rowDir }]}>
          <Globe size={18} color={colors.primary} />
          <AppText variant="body" weight="bold">
            {t('language')}
          </AppText>
        </View>
        <SegmentedControl
          value={language}
          onChange={setLanguage}
          options={[
            { value: 'ar', label: t('arabic') },
            { value: 'en', label: t('english') },
          ]}
        />
      </AppCard>

      {/* Theme */}
      <AppCard style={styles.card}>
        <View style={[styles.sectionLabelRow, { flexDirection: rowDir }]}>
          <SunMoon size={18} color={colors.primary} />
          <AppText variant="body" weight="bold">
            {t('theme')}
          </AppText>
        </View>
        <SegmentedControl
          value={themePreference}
          onChange={setThemePreference}
          options={[
            { value: 'light', label: t('themeLight') },
            { value: 'dark', label: t('themeDark') },
            { value: 'system', label: t('themeSystem') },
          ]}
        />
      </AppCard>

      <AppButton
        label={t('logout')}
        variant="danger"
        leftIcon={<LogOut size={18} color="#FFFFFF" />}
        onPress={handleLogout}
        fullWidth
        size="lg"
        style={styles.logoutBtn}
      />
    </ScreenContainer>
  );
}

function SettingsRow({
  icon,
  label,
  onPress,
  rowDir,
  ChevronIcon,
  isLast = false,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  rowDir: 'row' | 'row-reverse';
  ChevronIcon: React.ComponentType<{ size: number; color: string }>;
  isLast?: boolean;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.menuRow,
        {
          flexDirection: rowDir,
          backgroundColor: pressed ? colors.surfaceElevated : 'transparent',
          borderBottomColor: colors.divider,
          borderBottomWidth: isLast ? 0 : 1,
        },
      ]}
    >
      <View style={[styles.menuIconBox, { backgroundColor: colors.primarySoft }]}>{icon}</View>
      <AppText variant="body" weight="semiBold" numberOfLines={1} style={styles.flex1}>
        {label}
      </AppText>
      <ChevronIcon size={18} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  profileCard: { marginBottom: spacing.md },
  profileRow: { alignItems: 'center', gap: spacing.md },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { gap: spacing.md, marginBottom: spacing.md },
  menuCard: { marginBottom: spacing.md },
  menuRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    alignItems: 'center',
    gap: spacing.md,
  },
  menuIconBox: {
    width: 34,
    height: 34,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionLabelRow: { alignItems: 'center', gap: spacing.sm },
  logoutBtn: { marginTop: spacing.sm },
  flex1: { flex: 1, minWidth: 0 },
});
