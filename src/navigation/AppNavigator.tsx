import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import {
  NativeStackScreenProps,
  createNativeStackNavigator,
} from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BarChart3, Home, Receipt, Settings, ShieldAlert, Wallet } from 'lucide-react-native';
import { AuthStackParamList, MainTabParamList, RootStackParamList } from './types';
import { useAppTheme } from '../theme/ThemeContext';
import { useFinanceStore } from '../store/useFinanceStore';
import { AppText } from '../components/ui/AppText';
import { PermissionKey } from '../domain/types';
import { EmptyState, ScreenSkeleton } from '../components/feedback/FeedbackComponents';

// Auth Screens
import { LoginScreen } from '../screens/auth/LoginScreen';
import { RegisterCompanyScreen } from '../screens/auth/RegisterCompanyScreen';
import { RegisterIndividualScreen } from '../screens/auth/RegisterIndividualScreen';
import { ForgotPasswordScreen } from '../screens/auth/ForgotPasswordScreen';
import { PasswordRecoveryScreen } from '../screens/auth/PasswordRecoveryScreen';

// Main Tab Screens
import { HomeScreen } from '../screens/home/HomeScreen';
import { NotificationsScreen } from '../screens/home/NotificationsScreen';
import { TransactionsScreen } from '../screens/transactions/TransactionsScreen';
import { CreateTransactionScreen } from '../screens/transactions/CreateTransactionScreen';
import { TransactionDetailsScreen } from '../screens/transactions/TransactionDetailsScreen';
import { EditTransactionScreen } from '../screens/transactions/EditTransactionScreen';
import { WalletsScreen } from '../screens/wallets/WalletsScreen';
import { AccountFormScreen } from '../screens/wallets/AccountFormScreen';
import { AccountDetailsScreen } from '../screens/wallets/AccountDetailsScreen';
import { FinancialSessionScreen } from '../screens/sessions/FinancialSessionScreen';
import { OpenSessionScreen } from '../screens/sessions/OpenSessionScreen';
import { CloseSessionScreen } from '../screens/sessions/CloseSessionScreen';
import { ReportsScreen } from '../screens/reports/ReportsScreen';
import { EmployeesListScreen } from '../screens/employees/EmployeesListScreen';
import { EmployeeFormScreen } from '../screens/employees/EmployeeFormScreen';
import { EmployeeDetailsScreen } from '../screens/employees/EmployeeDetailsScreen';
import { ResetEmployeePasswordScreen } from '../screens/employees/ResetEmployeePasswordScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { ProfileEditScreen } from '../screens/settings/ProfileEditScreen';
import { CompanyInfoScreen } from '../screens/settings/CompanyInfoScreen';
import { CommissionSettingsScreen } from '../screens/settings/CommissionSettingsScreen';
import { SecuritySettingsScreen } from '../screens/settings/SecuritySettingsScreen';
import { CreditDetailsScreen, DebtDetailsScreen } from '../screens/transactions/OutstandingDetailsScreen';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const RootStack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

function withPermission<T extends keyof RootStackParamList>(
  Screen: React.ComponentType<NativeStackScreenProps<RootStackParamList, T>>,
  route: T,
  permission: PermissionKey
) {
  function ProtectedScreen(props: NativeStackScreenProps<RootStackParamList, T>) {
    const allowed = useFinanceStore((state) => state.hasPermission(permission));
    const { colors, t } = useAppTheme();
    if (!allowed) {
      return (
        <EmptyState
          icon={<ShieldAlert size={28} color={colors.danger} />}
          title={t('accessRestricted')}
          description={t('accessRestrictedBody')}
        />
      );
    }
    return <Screen {...props} />;
  }
  ProtectedScreen.displayName = `${String(route)}PermissionGate`;
  return ProtectedScreen;
}

const WalletAccountFormRoute = withPermission(AccountFormScreen, 'AccountForm', 'manage_wallets');
const OpenSessionRoute = withPermission(OpenSessionScreen, 'OpenSession', 'manage_sessions');
const CloseSessionRoute = withPermission(CloseSessionScreen, 'CloseSession', 'manage_sessions');
const EmployeesListRoute = withPermission(EmployeesListScreen, 'EmployeesList', 'manage_employees');
const EmployeeFormRoute = withPermission(EmployeeFormScreen, 'EmployeeForm', 'manage_employees');
const EmployeeDetailsRoute = withPermission(EmployeeDetailsScreen, 'EmployeeDetails', 'manage_employees');
const ResetEmployeePasswordRoute = withPermission(
  ResetEmployeePasswordScreen,
  'ResetEmployeePassword',
  'manage_employees'
);
const CompanyInfoRoute = withPermission(CompanyInfoScreen, 'CompanyInfo', 'manage_employees');
const CommissionSettingsRoute = withPermission(
  CommissionSettingsScreen,
  'CommissionSettings',
  'manage_commissions'
);
const EditTransactionRoute = withPermission(
  EditTransactionScreen,
  'EditTransaction',
  'edit_transactions'
);

function MainTabsNavigator() {
  const { colors, t, fonts } = useAppTheme();
  const insets = useSafeAreaInsets();
  const canViewReports = useFinanceStore((s) => s.hasPermission('view_reports'));

  const tabHeight = 62 + Math.max(insets.bottom, Platform.OS === 'android' ? 8 : 0);

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: {
          fontFamily: fonts.semiBold,
          fontSize: 11,
          marginBottom: 4,
        },
        tabBarStyle: {
          backgroundColor: colors.tabBarBackground,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: tabHeight,
          paddingTop: 6,
          paddingBottom: Math.max(insets.bottom, 6),
        },
      }}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeScreen}
        options={{
          title: t('tabHome'),
          tabBarIcon: ({ color, size }) => <Home size={size} color={color} strokeWidth={2} />,
        }}
      />
      <Tab.Screen
        name="TransactionsTab"
        component={TransactionsScreen}
        options={{
          title: t('tabTransactions'),
          tabBarIcon: ({ color, size }) => <Receipt size={size} color={color} strokeWidth={2} />,
        }}
      />
      <Tab.Screen
        name="WalletsTab"
        component={WalletsScreen}
        options={{
          title: t('tabWallets'),
          tabBarIcon: ({ color, size }) => <Wallet size={size} color={color} strokeWidth={2} />,
        }}
      />
      {canViewReports ? (
        <Tab.Screen
          name="ReportsTab"
          component={ReportsScreen}
          options={{
            title: t('tabReports'),
            tabBarIcon: ({ color, size }) => <BarChart3 size={size} color={color} strokeWidth={2} />,
          }}
        />
      ) : null}
      <Tab.Screen
        name="SettingsTab"
        component={SettingsScreen}
        options={{
          title: t('tabSettings'),
          tabBarIcon: ({ color, size }) => <Settings size={size} color={color} strokeWidth={2} />,
        }}
      />
    </Tab.Navigator>
  );
}

export function AppNavigator() {
  const { colors, isDark } = useAppTheme();
  const isAuthenticated = useFinanceStore((s) => s.isAuthenticated);
  const isAuthLoading = useFinanceStore((s) => s.isAuthLoading);
  const authError = useFinanceStore((s) => s.authError);

  const navTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.textPrimary,
      border: colors.border,
      notification: colors.danger,
    },
  };

  if (isAuthLoading) {
    return <ScreenSkeleton variant="dashboard" />;
  }

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      {authError ? (
        <View style={[styles.authError, { backgroundColor: colors.dangerSoft }]}>
          <AppText variant="caption" color={colors.danger}>
            {authError}
          </AppText>
        </View>
      ) : null}
      <NavigationContainer theme={navTheme}>
        {!isAuthenticated ? (
          <AuthStack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
            <AuthStack.Screen name="Login" component={LoginScreen} />
            <AuthStack.Screen name="RegisterCompany" component={RegisterCompanyScreen} />
            <AuthStack.Screen name="RegisterIndividual" component={RegisterIndividualScreen} />
            <AuthStack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
            <AuthStack.Screen name="PasswordRecovery" component={PasswordRecoveryScreen} />
          </AuthStack.Navigator>
        ) : (
          <RootStack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
            <RootStack.Screen name="MainTabs" component={MainTabsNavigator} />
            <RootStack.Screen name="Notifications" component={NotificationsScreen} />
            <RootStack.Screen
              name="CreateTransaction"
              component={CreateTransactionScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen name="TransactionDetails" component={TransactionDetailsScreen} />
            <RootStack.Screen name="DebtDetails" component={DebtDetailsScreen} />
            <RootStack.Screen name="CreditDetails" component={CreditDetailsScreen} />
            <RootStack.Screen name="EditTransaction" component={EditTransactionRoute} />
            <RootStack.Screen name="AccountForm" component={WalletAccountFormRoute} />
            <RootStack.Screen name="AccountDetails" component={AccountDetailsScreen} />
            <RootStack.Screen name="FinancialSession" component={FinancialSessionScreen} />
            <RootStack.Screen name="OpenSession" component={OpenSessionRoute} />
            <RootStack.Screen name="CloseSession" component={CloseSessionRoute} />
            <RootStack.Screen name="EmployeesList" component={EmployeesListRoute} />
            <RootStack.Screen name="EmployeeForm" component={EmployeeFormRoute} />
            <RootStack.Screen name="EmployeeDetails" component={EmployeeDetailsRoute} />
            <RootStack.Screen name="ResetEmployeePassword" component={ResetEmployeePasswordRoute} />
            <RootStack.Screen name="ProfileEdit" component={ProfileEditScreen} />
            <RootStack.Screen name="CompanyInfo" component={CompanyInfoRoute} />
            <RootStack.Screen name="CommissionSettings" component={CommissionSettingsRoute} />
            <RootStack.Screen name="SecuritySettings" component={SecuritySettingsScreen} />
          </RootStack.Navigator>
        )}
      </NavigationContainer>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  authError: { paddingHorizontal: 16, paddingVertical: 10 },
});
