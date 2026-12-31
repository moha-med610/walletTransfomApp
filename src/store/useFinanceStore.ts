import { create } from 'zustand';
import {
  AppNotification,
  CommissionRulesConfig,
  Company,
  FinancialSession,
  FinanceWorkspace,
  InstaPayAccount,
  PermissionKey,
  TransactionRecord,
  UserAccount,
  WalletAccount,
} from '../domain/types';
import { DEFAULT_COMMISSION_RULES } from '../domain/commission';

interface FinanceStoreState {
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  authError: string | null;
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
  getCurrentUser: () => UserAccount;
  getActiveSession: () => FinancialSession | null;
  hasPermission: (permission: PermissionKey) => boolean;
  setAuthLoading: (loading: boolean) => void;
  setAuthError: (error: string | null) => void;
  setWorkspace: (workspace: FinanceWorkspace) => void;
  clearWorkspace: () => void;
}

const EMPTY_COMPANY: Company = {
  id: '',
  name: '',
  accountType: 'individual',
  ownerName: '',
  phone: '',
  email: '',
  address: '',
  createdAt: '',
};

const EMPTY_WORKSPACE = {
  company: EMPTY_COMPANY,
  currentUserId: '',
  users: [],
  wallets: [],
  instaPayAccounts: [],
  sessions: [],
  transactions: [],
  notifications: [],
  commissionRules: DEFAULT_COMMISSION_RULES,
  cashDrawerBalance: 0,
  suspendedDrawerDebtBalance: 0,
  availableDrawerBalance: 0,
  cashDrawerLedgerBalance: null,
};

export const useFinanceStore = create<FinanceStoreState>()((set, get) => ({
  ...EMPTY_WORKSPACE,
  isAuthenticated: false,
  isAuthLoading: true,
  authError: null,

  getCurrentUser: () => {
    const state = get();
    const user = state.users.find((candidate) => candidate.id === state.currentUserId);
    if (!user) throw new Error('Authenticated workspace user is unavailable');
    return user;
  },

  getActiveSession: () => get().sessions.find((session) => session.status === 'open') ?? null,

  hasPermission: (permission) => {
    const state = get();
    const user = state.users.find((candidate) => candidate.id === state.currentUserId);
    if (!user) return false;
    return user.role === 'owner' || user.permissions.includes(permission);
  },

  setAuthLoading: (isAuthLoading) => set({ isAuthLoading }),

  setAuthError: (authError) => set({ authError }),

  setWorkspace: (workspace) =>
    set({
      ...workspace,
      isAuthenticated: true,
      isAuthLoading: false,
      authError: null,
    }),

  clearWorkspace: () =>
    set({
      ...EMPTY_WORKSPACE,
      isAuthenticated: false,
      isAuthLoading: false,
      authError: null,
    }),
}));
