import {
  AppNotification,
  CommissionRulesConfig,
  FinanceWorkspace,
  FinancialSession,
  InstaPayAccount,
  PermissionKey,
  TransactionAdjustmentEntry,
  TransactionRecord,
  TransactionSettlementEntry,
  TransactionStatus,
  TransactionStatusHistoryEntry,
  UserAccount,
  UserRole,
  WalletAccount,
} from '../domain/types';
import { roundMoney } from '../domain/commission';
import { requireSupabase } from '../lib/supabase';
import { useFinanceStore } from '../store/useFinanceStore';

type DbRow = Record<string, unknown>;
type PageResult = { data: unknown[] | null; error: { message: string } | null };
type QueryPage = (from: number, to: number) => PromiseLike<PageResult>;

const permissionKeys: PermissionKey[] = [
  'manage_employees',
  'manage_wallets',
  'manage_commissions',
  'create_transactions',
  'edit_transactions',
  'cancel_transactions',
  'override_commission',
  'manage_sessions',
  'view_reports',
  'view_balances',
];

function row(value: unknown, label: string): DbRow {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid ${label} record returned by Supabase`);
  }
  return value as DbRow;
}

function rows(value: unknown, label: string): DbRow[] {
  if (!Array.isArray(value)) {
    throw new Error(`Invalid ${label} collection returned by Supabase`);
  }
  return value.map((item) => row(item, label));
}

function string(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`Missing ${label} in Supabase response`);
  }
  return value;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function number(value: unknown, label: string): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid ${label} in Supabase response`);
  }
  return parsed;
}

function nullableNumber(value: unknown, label: string): number | null {
  return value == null ? null : number(value, label);
}

function bool(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`Invalid ${label} in Supabase response`);
  }
  return value;
}

async function fetchRows(queryPage: QueryPage): Promise<DbRow[]> {
  const result: DbRow[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await queryPage(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message);
    const page = rows(data ?? [], 'workspace');
    result.push(...page);
    if (page.length < pageSize) return result;
  }
}

async function fetchOne(query: PromiseLike<{ data: unknown; error: { message: string } | null }>, label: string) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return row(data, label);
}

function parseCommissionRules(records: DbRow[]): CommissionRulesConfig {
  let withdrawal: CommissionRulesConfig['withdrawal'] | undefined;
  let deposit: CommissionRulesConfig['deposit'] | undefined;
  for (const record of records) {
    const type = string(record.transaction_type, 'commission transaction type');
    const config = row(record.config, 'commission config');
    if (type === 'withdrawal') {
      if (withdrawal) throw new Error('Duplicate withdrawal commission configuration');
      withdrawal = {
        belowThresholdAmount: number(config.belowThresholdAmount, 'withdrawal threshold'),
        belowThresholdFee: number(config.belowThresholdFee, 'withdrawal base fee'),
        stepAmount: number(config.stepAmount, 'withdrawal step amount'),
        stepFee: number(config.stepFee, 'withdrawal step fee'),
      };
    } else if (type === 'deposit') {
      if (deposit) throw new Error('Duplicate deposit commission configuration');
      deposit = {
        freeAboveAmount: number(config.freeAboveAmount, 'deposit free threshold'),
        feeAtOrBelow: number(config.feeAtOrBelow, 'deposit fee'),
      };
    } else if (type === 'transfer') {
      // Legacy commission rules are ignored and cleaned up by migration
      continue;
    } else {
      throw new Error(`Unsupported commission transaction type ${type}`);
    }
  }
  if (!withdrawal) {
    withdrawal = {
      belowThresholdAmount: 1000,
      belowThresholdFee: 5,
      stepAmount: 1000,
      stepFee: 10,
    };
  }
  if (!deposit) {
    deposit = {
      freeAboveAmount: 500,
      feeAtOrBelow: 5,
    };
  }
  if (!withdrawal || !deposit) {
    throw new Error('Workspace commission rules are incomplete');
  }
  return { withdrawal, deposit };
}

function statusHistory(
  transactionId: string,
  entries: DbRow[],
  userNames: Map<string, string>
): TransactionStatusHistoryEntry[] {
  return entries
    .filter((entry) => entry.transaction_id === transactionId)
    .map((entry) => ({
      id: string(entry.id, 'transaction status history id'),
      oldStatus: (optionalString(entry.old_status) ?? null) as TransactionStatusHistoryEntry['oldStatus'],
      newStatus: string(entry.new_status, 'transaction status') as TransactionStatus,
      changedBy: userNames.get(string(entry.changed_by, 'status actor')) ?? 'Unknown',
      reason: optionalString(entry.reason),
      changedAt: string(entry.changed_at, 'status timestamp'),
    }));
}

function adjustments(
  transactionId: string,
  entries: DbRow[],
  userNames: Map<string, string>
): TransactionAdjustmentEntry[] {
  return entries
    .filter((entry) => entry.transaction_id === transactionId)
    .map((entry) => ({
      id: string(entry.id, 'transaction adjustment id'),
      field: string(entry.field_changed, 'adjusted field'),
      oldValue: optionalString(entry.old_value) ?? '',
      newValue: optionalString(entry.new_value) ?? '',
      reason: string(entry.reason, 'adjustment reason'),
      adjustedBy: userNames.get(string(entry.adjusted_by, 'adjustment actor')) ?? 'Unknown',
      adjustedAt: string(entry.adjusted_at, 'adjustment timestamp'),
    }));
}

export const workspaceService = {
  async refreshCurrent(): Promise<FinanceWorkspace> {
    const supabase = requireSupabase();
    const { data, error } = await supabase.auth.getUser();
    if (error) throw new Error(error.message);
    if (!data.user) throw new Error('Your session has expired. Sign in again.');
    const workspace = await this.load(data.user.id);
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(sessionError.message);
    if (sessionData.session?.user.id !== data.user.id) {
      throw new Error('Your session changed before workspace synchronization completed');
    }
    const currentState = useFinanceStore.getState();
    if (!currentState.isAuthenticated || currentState.currentUserId !== data.user.id) {
      throw new Error('Workspace synchronization was superseded by an authentication change');
    }
    useFinanceStore.getState().setWorkspace(workspace);
    return workspace;
  },

  async load(userId: string): Promise<FinanceWorkspace> {
    const supabase = requireSupabase();
    const memberships = await fetchRows((from, to) =>
      supabase
        .from('company_members')
        .select('*')
        .eq('user_id', userId)
        .eq('is_active', true)
        .range(from, to)
    );
    if (memberships.length !== 1) {
      throw new Error('Your account must have exactly one active workspace membership');
    }
    const currentMembership = memberships[0];
    const companyId = string(currentMembership.company_id, 'workspace company id');

    const [
      company,
      balanceSummary,
      members,
      roles,
      permissions,
      rolePermissions,
      memberPermissions,
      profiles,
      wallets,
      instapay,
      sessions,
      sessionBalances,
      transactions,
      statusHistoryRows,
      adjustmentRows,
      settlementRows,
      notifications,
      commissionRows,
    ] = await Promise.all([
      fetchOne(
        supabase.from('companies').select('*').eq('id', companyId).single(),
        'company'
      ),
      fetchOne(supabase.rpc('get_financial_balance_summary'), 'financial balance summary'),
      fetchRows((from, to) =>
        supabase.from('company_members').select('*').eq('company_id', companyId).range(from, to)
      ),
      fetchRows((from, to) =>
        supabase.from('roles').select('*').range(from, to)
      ),
      fetchRows((from, to) =>
        supabase.from('permissions').select('*').range(from, to)
      ),
      fetchRows((from, to) =>
        supabase.from('role_permissions').select('*').range(from, to)
      ),
      fetchRows((from, to) =>
        supabase.from('member_permissions').select('*').range(from, to)
      ),
      fetchRows((from, to) =>
        supabase.from('profiles').select('*').range(from, to)
      ),
      fetchRows((from, to) =>
        supabase.from('wallets').select('*').eq('company_id', companyId).range(from, to)
      ),
      fetchRows((from, to) =>
        supabase.from('instapay_accounts').select('*').eq('company_id', companyId).range(from, to)
      ),
      fetchRows((from, to) =>
        supabase
          .from('financial_sessions')
          .select('*')
          .eq('company_id', companyId)
          .order('session_date', { ascending: false })
          .range(from, to)
      ),
      fetchRows((from, to) =>
        supabase
          .from('session_opening_balances')
          .select('*')
          .eq('company_id', companyId)
          .range(from, to)
      ),
      fetchRows((from, to) =>
        supabase
          .from('transactions')
          .select('*')
          .eq('company_id', companyId)
          .order('original_transaction_date', { ascending: false })
          .range(from, to)
      ),
      fetchRows((from, to) =>
        supabase
          .from('transaction_status_history')
          .select('*')
          .eq('company_id', companyId)
          .order('changed_at', { ascending: true })
          .range(from, to)
      ),
      fetchRows((from, to) =>
        supabase
          .from('transaction_adjustments')
          .select('*')
          .eq('company_id', companyId)
          .order('adjusted_at', { ascending: true })
          .range(from, to)
      ),
      fetchRows((from, to) =>
        supabase
          .from('transaction_settlements')
          .select('*')
          .eq('company_id', companyId)
          .order('settled_at', { ascending: true })
          .range(from, to)
      ),
      fetchRows((from, to) =>
        supabase
          .from('notifications')
          .select('*')
          .eq('company_id', companyId)
          .order('created_at', { ascending: false })
          .range(from, to)
      ),
      fetchRows((from, to) =>
        supabase.from('commission_rules').select('*').eq('company_id', companyId).eq('is_active', true).range(from, to)
      ),
    ]);

    const profileById = new Map(
      profiles.map((profile) => [string(profile.id, 'profile id'), profile])
    );
    const roleById = new Map(
      roles.map((role) => [string(role.id, 'role id'), string(role.code, 'role code')])
    );
    const permissionCodeById = new Map(
      permissions.map((permission) => [
        string(permission.id, 'permission id'),
        string(permission.code, 'permission code'),
      ])
    );
    const rolePermissionCodes = new Map<string, Set<string>>();
    for (const assignment of rolePermissions) {
      const roleId = string(assignment.role_id, 'role permission role id');
      const code = permissionCodeById.get(string(assignment.permission_id, 'permission id'));
      if (code) {
        const codes = rolePermissionCodes.get(roleId) ?? new Set<string>();
        codes.add(code);
        rolePermissionCodes.set(roleId, codes);
      }
    }
    const explicitPermissions = new Map<string, Map<string, boolean>>();
    for (const assignment of memberPermissions) {
      const memberId = string(assignment.company_member_id, 'member permission id');
      const code = permissionCodeById.get(string(assignment.permission_id, 'permission id'));
      if (!code) continue;
      const overrides = explicitPermissions.get(memberId) ?? new Map<string, boolean>();
      overrides.set(code, bool(assignment.granted, 'permission grant'));
      explicitPermissions.set(memberId, overrides);
    }

    const users: UserAccount[] = members.map((member) => {
      const id = string(member.user_id, 'member user id');
      const profile = profileById.get(id);
      if (!profile) throw new Error(`Workspace profile ${id} is not available`);
      const roleId = string(member.role_id, 'member role id');
      const role = roleById.get(roleId);
      if (role !== 'owner' && role !== 'admin' && role !== 'employee') {
        throw new Error(`Unsupported workspace role ${String(role)}`);
      }
      const codes = new Set(rolePermissionCodes.get(roleId) ?? []);
      for (const [permission, granted] of explicitPermissions.get(string(member.id, 'member id')) ?? []) {
        if (granted) codes.add(permission);
        else codes.delete(permission);
      }
      return {
        id,
        companyId,
        fullName: string(profile.full_name, 'profile name'),
        phone: optionalString(profile.phone) ?? '',
        email: string(profile.email, 'profile email'),
        role: role as UserRole,
        isActive: bool(member.is_active, 'member active state'),
        permissions: [...codes].filter((code): code is PermissionKey =>
          permissionKeys.includes(code as PermissionKey)
        ),
        createdAt: string(member.created_at, 'member created date'),
        lastActiveAt: string(profile.updated_at ?? profile.created_at, 'profile update date'),
      };
    });
    const currentUser = users.find((user) => user.id === userId);
    if (!currentUser) throw new Error('Authenticated user is not an active workspace member');

    const userNames = new Map(users.map((user) => [user.id, user.fullName]));
    const settlementRowsByTransaction = new Map<string, DbRow[]>();
    for (const settlement of settlementRows) {
      if (settlement.transaction_id == null) continue;
      const transactionId = string(settlement.transaction_id, 'settlement transaction id');
      const history = settlementRowsByTransaction.get(transactionId) ?? [];
      history.push(settlement);
      settlementRowsByTransaction.set(transactionId, history);
    }
    const walletBalanceSummaries = new Map(
      rows(balanceSummary.wallets, 'wallet balance summary').map((summary) => [
        string(summary.account_id, 'wallet summary account id'),
        summary,
      ])
    );
    const instaPayBalanceSummaries = new Map(
      rows(balanceSummary.instapay_accounts, 'InstaPay balance summary').map((summary) => [
        string(summary.account_id, 'InstaPay summary account id'),
        summary,
      ])
    );
    const walletRecords: WalletAccount[] = wallets.map((wallet) => ({
      id: string(wallet.id, 'wallet id'),
      companyId,
      name: string(wallet.name, 'wallet name'),
      provider: string(wallet.provider, 'wallet provider') as WalletAccount['provider'],
      phoneNumber: string(wallet.phone_number, 'wallet phone'),
      openingBalance: number(wallet.opening_balance, 'wallet opening balance'),
      grossBalance: number(wallet.current_balance, 'wallet gross balance'),
      availableBalance: number(
        walletBalanceSummaries.get(string(wallet.id, 'wallet id'))?.available_balance,
        'wallet available balance'
      ),
      ledgerBalance: nullableNumber(
        walletBalanceSummaries.get(string(wallet.id, 'wallet id'))?.ledger_balance,
        'wallet ledger balance'
      ),
      isActive: bool(wallet.is_active, 'wallet active state'),
      createdAt: string(wallet.created_at, 'wallet creation date'),
    }));
    const instaPayRecords: InstaPayAccount[] = instapay.map((account) => ({
      id: string(account.id, 'InstaPay account id'),
      companyId,
      name: string(account.name, 'InstaPay account name'),
      ipaAddress: string(account.ipa_address, 'InstaPay address'),
      phoneNumber: string(account.phone_number, 'InstaPay phone'),
      bankName: string(account.bank_name, 'bank name'),
      openingBalance: number(account.opening_balance, 'InstaPay opening balance'),
      grossBalance: number(account.current_balance, 'InstaPay gross balance'),
      availableBalance: number(
        instaPayBalanceSummaries.get(string(account.id, 'InstaPay account id'))?.available_balance,
        'InstaPay available balance'
      ),
      ledgerBalance: nullableNumber(
        instaPayBalanceSummaries.get(string(account.id, 'InstaPay account id'))?.ledger_balance,
        'InstaPay ledger balance'
      ),
      isActive: bool(account.is_active, 'InstaPay active state'),
      createdAt: string(account.created_at, 'InstaPay creation date'),
    }));
    const accountNames = new Map([
      ...walletRecords.map((account) => [account.id, account.name] as const),
      ...instaPayRecords.map((account) => [account.id, account.name] as const),
    ]);
    const accountTypes = new Map([
      ...walletRecords.map((account) => [account.id, 'wallet'] as const),
      ...instaPayRecords.map((account) => [account.id, 'instapay'] as const),
    ]);
    const sessionRecords: FinancialSession[] = sessions.map((session) => {
      const sessionId = string(session.id, 'session id');
      const balances = sessionBalances.filter((balance) => balance.session_id === sessionId);
      return {
        id: sessionId,
        companyId,
        sessionDate: string(session.session_date, 'session date'),
        status: string(session.status, 'session status') as FinancialSession['status'],
        openingCashDrawer: number(session.opening_cash_drawer, 'opening cash drawer'),
        closingCashDrawer:
          session.closing_cash_drawer == null
            ? undefined
            : number(session.closing_cash_drawer, 'closing cash drawer'),
        cashReconciliationAdjustment: number(
          session.cash_reconciliation_adjustment ?? 0,
          'cash reconciliation adjustment'
        ),
        cashAdjustmentReason: optionalString(session.cash_adjustment_reason),
        accountSnapshots: balances
          .filter((balance) => balance.account_type === 'wallet' || balance.account_type === 'instapay')
          .map((balance) => {
            const accountId = string(balance.account_id, 'snapshot account id');
            const type = accountTypes.get(accountId);
            if (!type) throw new Error(`Session snapshot account ${accountId} is unavailable`);
            return {
              accountId,
              accountType: type,
              accountName: accountNames.get(accountId) ?? '',
              openingBalance: number(balance.opening_balance, 'account opening balance'),
              closingBalance:
                balance.closing_balance == null
                  ? undefined
                  : number(balance.closing_balance, 'account closing balance'),
              reconciliationAdjustment: number(
                balance.reconciliation_adjustment ?? 0,
                'account reconciliation adjustment'
              ),
              adjustmentReason: optionalString(balance.adjustment_reason),
            };
          }),
        openedBy: userNames.get(string(session.opened_by, 'session opener')) ?? 'Unknown',
        openedAt: string(session.opened_at, 'session opening timestamp'),
        closedBy: optionalString(session.closed_by)
          ? userNames.get(string(session.closed_by, 'session closer')) ?? 'Unknown'
          : undefined,
        closedAt: optionalString(session.closed_at),
        notes: optionalString(session.notes),
      };
    });

    const transactionRecords: TransactionRecord[] = transactions.map((transaction) => {
      const serviceType = string(transaction.service_type, 'transaction service type');
      const accountId = string(
        serviceType === 'wallet' ? transaction.wallet_id : transaction.instapay_account_id,
        'transaction account id'
      );
      if (serviceType !== 'wallet' && serviceType !== 'instapay') {
        throw new Error(`Unsupported transaction service type ${serviceType}`);
      }
      const createdBy = string(transaction.created_by, 'transaction creator');
      const amount = number(transaction.amount, 'transaction amount');
      const settledAmount = number(transaction.settled_amount ?? 0, 'settled transaction amount');
      const settlementHistory: TransactionSettlementEntry[] = (
        settlementRowsByTransaction.get(string(transaction.id, 'transaction id')) ?? []
      ).map((settlement) => {
        const settledBy = string(settlement.settled_by, 'settlement actor');
        return {
          id: string(settlement.id, 'settlement id'),
          amount: number(settlement.amount, 'settlement amount'),
          settledBy: userNames.get(settledBy) ?? 'Unknown',
          settledAt: string(settlement.settled_at, 'settlement timestamp'),
          sessionId: string(settlement.session_id, 'settlement session id'),
        };
      });
      return {
        id: string(transaction.id, 'transaction id'),
        companyId,
        sessionId: string(transaction.session_id, 'transaction session id'),
        receivedSessionId: optionalString(transaction.received_session_id) ?? null,
        serviceType,
        transactionType: string(transaction.transaction_type, 'transaction type') as TransactionRecord['transactionType'],
        accountId,
        accountName: accountNames.get(accountId) ?? 'Unknown account',
        customerName: optionalString(transaction.customer_name) ?? null,
        customerPhone: optionalString(transaction.customer_phone) ?? null,
        amount,
        settledAmount,
        remainingAmount: Math.max(0, roundMoney(amount - settledAmount)),
        calculatedCommission: number(transaction.calculated_commission, 'calculated commission'),
        commission: number(transaction.commission, 'transaction commission'),
        commissionOverridden: bool(transaction.commission_overridden, 'commission override state'),
        commissionOverrideReason: optionalString(transaction.commission_override_reason) ?? null,
        status: string(transaction.status, 'transaction status') as TransactionRecord['status'],
        originalTransactionDate: string(transaction.original_transaction_date, 'transaction date'),
        updatedAt: string(transaction.updated_at, 'transaction update date'),
        receivedAt: optionalString(transaction.received_at) ?? null,
        settledAt: optionalString(transaction.settled_at) ?? null,
        settledBy: optionalString(transaction.settled_by) ?? null,
        notes: optionalString(transaction.notes) ?? null,
        createdById: createdBy,
        createdByName: userNames.get(createdBy) ?? 'Unknown',
        statusHistory: statusHistory(string(transaction.id, 'transaction id'), statusHistoryRows, userNames),
        adjustments: adjustments(string(transaction.id, 'transaction id'), adjustmentRows, userNames),
        settlementHistory,
      };
    });

    const companyOwnerId = string(company.owner_id, 'company owner id');
    const ownerProfile = profileById.get(companyOwnerId);
    if (!ownerProfile) throw new Error('Company owner profile is not available');
    return {
      company: {
        id: companyId,
        name: string(company.name, 'company name'),
        accountType: string(company.account_type, 'company account type') as FinanceWorkspace['company']['accountType'],
        ownerName: string(ownerProfile.full_name, 'company owner name'),
        phone: string(company.phone, 'company phone'),
        email: string(company.email, 'company email'),
        address: optionalString(company.address) ?? '',
        createdAt: string(company.created_at, 'company creation date'),
      },
      currentUserId: userId,
      users,
      wallets: walletRecords,
      instaPayAccounts: instaPayRecords,
      sessions: sessionRecords,
      transactions: transactionRecords,
      notifications: notifications.map((notification): AppNotification => ({
        id: string(notification.id, 'notification id'),
        titleAr: string(notification.title_ar, 'Arabic notification title'),
        titleEn: string(notification.title_en, 'English notification title'),
        bodyAr: string(notification.body_ar, 'Arabic notification body'),
        bodyEn: string(notification.body_en, 'English notification body'),
        type: string(notification.type, 'notification type') as AppNotification['type'],
        isRead: bool(notification.is_read, 'notification read state'),
        createdAt: string(notification.created_at, 'notification creation date'),
      })),
      commissionRules: parseCommissionRules(commissionRows),
      cashDrawerBalance: roundMoney(
        number(balanceSummary.cash_drawer_balance, 'cash drawer balance')
      ),
      suspendedDrawerDebtBalance: roundMoney(
        number(balanceSummary.suspended_drawer_debt_balance, 'suspended drawer debt balance')
      ),
      availableDrawerBalance: roundMoney(
        number(balanceSummary.available_drawer_balance, 'available drawer balance')
      ),
      cashDrawerLedgerBalance: nullableNumber(
        balanceSummary.cash_drawer_ledger_balance,
        'cash drawer ledger balance'
      ),
    };
  },
};
