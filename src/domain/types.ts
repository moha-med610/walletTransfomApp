export type AppLanguage = 'ar' | 'en';
export type ThemePreference = 'light' | 'dark' | 'system';

export type AccountType = 'company' | 'individual';
export type UserRole = 'owner' | 'admin' | 'employee';

export type PermissionKey =
  | 'manage_employees'
  | 'manage_wallets'
  | 'manage_commissions'
  | 'create_transactions'
  | 'edit_transactions'
  | 'cancel_transactions'
  | 'override_commission'
  | 'manage_sessions'
  | 'view_reports'
  | 'view_balances';

export type ServiceType = 'wallet' | 'instapay';
export type TransactionType = 'withdrawal' | 'deposit';
export type TransactionStatus =
  | 'received_cash'
  | 'not_received_cash'
  | 'completed'
  | 'cancelled';

export interface Company {
  id: string;
  name: string;
  accountType: AccountType;
  ownerName: string;
  phone: string;
  email: string;
  address: string;
  createdAt: string;
}

export interface UserAccount {
  id: string;
  companyId: string;
  fullName: string;
  phone: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  permissions: PermissionKey[];
  createdAt: string;
  lastActiveAt: string;
}

export interface WalletAccount {
  id: string;
  companyId: string;
  name: string;
  provider: 'Vodafone Cash' | 'Orange Cash' | 'Etisalat Cash' | 'WE Pay' | 'Other';
  phoneNumber: string;
  openingBalance: number;
  grossBalance: number;
  availableBalance: number;
  ledgerBalance: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface InstaPayAccount {
  id: string;
  companyId: string;
  name: string;
  ipaAddress: string;
  phoneNumber: string;
  bankName: string;
  openingBalance: number;
  grossBalance: number;
  availableBalance: number;
  ledgerBalance: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface CommissionRulesConfig {
  withdrawal: {
    belowThresholdAmount: number; // default 1000
    belowThresholdFee: number; // default 5
    stepAmount: number; // default 1000
    stepFee: number; // default 10
  };
  deposit: {
    freeAboveAmount: number; // default 500
    feeAtOrBelow: number; // default 5
  };
}

export type CommissionRulesPatch = {
  withdrawal?: Partial<CommissionRulesConfig['withdrawal']>;
  deposit?: Partial<CommissionRulesConfig['deposit']>;
};

export interface FinancialReportSummary {
  cashIn: number;
  cashOut: number;
  totalWithdrawals: number;
  totalDeposits: number;
  transactionCount: number;
  withdrawalCommissions: number;
  depositCommissions: number;
  totalCommissions: number;
  totalDebt: number;
  debtCount: number;
  totalCredit: number;
  creditCount: number;
}

export interface TransactionStatusHistoryEntry {
  id: string;
  oldStatus: TransactionStatus | null;
  newStatus: TransactionStatus;
  changedBy: string;
  reason?: string;
  changedAt: string;
}

export interface TransactionAdjustmentEntry {
  id: string;
  field: string;
  oldValue: string;
  newValue: string;
  reason: string;
  adjustedBy: string;
  adjustedAt: string;
}

export interface TransactionSettlementEntry {
  id: string;
  amount: number;
  settledBy: string;
  settledAt: string;
  sessionId: string;
}

export interface TransactionRecord {
  id: string;
  companyId: string;
  sessionId: string;
  receivedSessionId?: string | null;
  serviceType: ServiceType;
  transactionType: TransactionType;
  accountId: string;
  accountName: string;
  customerName: string | null;
  customerPhone: string | null;
  amount: number;
  settledAmount: number;
  remainingAmount: number;
  calculatedCommission: number;
  commission: number;
  commissionOverridden: boolean;
  commissionOverrideReason?: string | null;
  status: TransactionStatus;
  originalTransactionDate: string; // ISO UTC
  updatedAt: string; // ISO UTC
  receivedAt: string | null; // ISO UTC
  settledAt?: string | null;
  settledBy?: string | null;
  notes?: string | null;
  createdById: string;
  createdByName: string;
  statusHistory: TransactionStatusHistoryEntry[];
  adjustments: TransactionAdjustmentEntry[];
  settlementHistory: TransactionSettlementEntry[];
}

export interface SessionAccountSnapshot {
  accountId: string;
  accountType: 'wallet' | 'instapay';
  accountName: string;
  openingBalance: number;
  closingBalance?: number;
  reconciliationAdjustment?: number;
  adjustmentReason?: string;
}

export interface FinancialSession {
  id: string;
  companyId: string;
  sessionDate: string; // YYYY-MM-DD
  status: 'open' | 'closed';
  openingCashDrawer: number;
  closingCashDrawer?: number;
  cashReconciliationAdjustment?: number;
  cashAdjustmentReason?: string;
  accountSnapshots: SessionAccountSnapshot[];
  openedBy: string;
  openedAt: string;
  closedBy?: string;
  closedAt?: string;
  notes?: string;
}

export interface AppNotification {
  id: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  type: 'info' | 'warning' | 'success';
  isRead: boolean;
  createdAt: string;
}

export interface FinanceWorkspace {
  company: Company;
  currentUserId: string;
  users: UserAccount[];
  wallets: WalletAccount[];
  instaPayAccounts: InstaPayAccount[];
  sessions: FinancialSession[];
  transactions: TransactionRecord[];
  notifications: AppNotification[];
  commissionRules: CommissionRulesConfig;
  cashDrawerBalance: number;
  suspendedDrawerDebtBalance: number;
  availableDrawerBalance: number;
  cashDrawerLedgerBalance: number | null;
}
