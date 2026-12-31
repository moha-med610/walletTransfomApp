import { ServiceType, TransactionType } from '../domain/types';

export type AuthStackParamList = {
  Login: undefined;
  RegisterCompany: undefined;
  RegisterIndividual: undefined;
  ForgotPassword: undefined;
  PasswordRecovery: undefined;
};

export type MainTabParamList = {
  HomeTab: undefined;
  TransactionsTab: { initialTab?: 'all' | 'pending' } | undefined;
  WalletsTab: { initialSegment?: 'wallet' | 'instapay' } | undefined;
  ReportsTab: undefined;
  SettingsTab: undefined;
};

export type RootStackParamList = {
  MainTabs: undefined;
  Notifications: undefined;
  CreateTransaction: { defaultType?: TransactionType; defaultService?: ServiceType } | undefined;
  TransactionDetails: { transactionId: string };
  DebtDetails: undefined;
  CreditDetails: undefined;
  EditTransaction: { transactionId: string };
  AccountForm: { accountType: 'wallet' | 'instapay'; accountId?: string };
  AccountDetails: { accountType: 'wallet' | 'instapay'; accountId: string };
  FinancialSession: undefined;
  OpenSession: undefined;
  CloseSession: undefined;
  EmployeesList: undefined;
  EmployeeForm: { employeeId?: string };
  EmployeeDetails: { employeeId: string };
  ResetEmployeePassword: { employeeId: string };
  ProfileEdit: undefined;
  CompanyInfo: undefined;
  CommissionSettings: undefined;
  SecuritySettings: undefined;
};
