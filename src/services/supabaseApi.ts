import { requireSupabase } from '../lib/supabase';
import {
  BootstrapWorkspaceRpcParams,
  CloseSessionRpcParams,
  CreateTransactionRpcParams,
  OpenSessionRpcParams,
} from '../lib/supabaseTypes';

/**
 * Supabase API service layer (Phase 3 ready).
 * All sensitive financial operations delegate strictly to PostgreSQL RPCs.
 * Never trusts client-side company_id or client-side balance calculations.
 */
export const supabaseApi = {
  // ---------------------------------------------------------------------------
  // Authentication
  // ---------------------------------------------------------------------------
  async signIn(email: string, password: string) {
    const sb = requireSupabase();
    return sb.auth.signInWithPassword({ email, password });
  },

  async signUp(
    email: string,
    password: string,
    metadata: {
      full_name: string;
      phone: string;
      account_type: 'company' | 'individual';
      company_name: string;
    }
  ) {
    const sb = requireSupabase();
    return sb.auth.signUp({
      email,
      password,
      options: { data: metadata },
    });
  },

  async signOut() {
    const sb = requireSupabase();
    return sb.auth.signOut();
  },

  async sendPasswordReset(email: string) {
    const sb = requireSupabase();
    return sb.auth.resetPasswordForEmail(email);
  },

  async bootstrapWorkspace(params: BootstrapWorkspaceRpcParams) {
    const sb = requireSupabase();
    return sb.rpc('bootstrap_workspace', params);
  },

  // ---------------------------------------------------------------------------
  // Wallets & InstaPay (RLS scoped to current_user_company_id())
  // ---------------------------------------------------------------------------
  async fetchWallets() {
    const sb = requireSupabase();
    return sb.from('wallets').select('*').order('created_at', { ascending: true });
  },

  async fetchInstaPayAccounts() {
    const sb = requireSupabase();
    return sb.from('instapay_accounts').select('*').order('created_at', { ascending: true });
  },

  // ---------------------------------------------------------------------------
  // Transactions & Atomic Financial RPCs
  // ---------------------------------------------------------------------------
  async fetchTransactions(limit = 50) {
    const sb = requireSupabase();
    return sb
      .from('transactions')
      .select('*')
      .order('original_transaction_date', { ascending: false })
      .limit(limit);
  },

  async fetchOutstandingTransactions(params: {
    kind: 'debt' | 'credit';
    search?: string | null;
    accountId?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    sort: 'newest' | 'oldest';
    limit: number;
    offset: number;
  }) {
    const sb = requireSupabase();
    return sb.rpc('get_outstanding_transactions', {
      p_kind: params.kind,
      p_search: params.search ?? null,
      p_account_id: params.accountId ?? null,
      p_date_from: params.dateFrom ?? null,
      p_date_to: params.dateTo ?? null,
      p_sort: params.sort,
      p_limit: params.limit,
      p_offset: params.offset,
    });
  },

  async fetchOutstandingSummary() {
    const sb = requireSupabase();
    return sb.rpc('get_outstanding_summary');
  },

  async fetchFinancialReportSummary(params: {
    sessionId: string | null;
    serviceType: 'wallet' | 'instapay' | null;
    allSessions: boolean;
  }) {
    const sb = requireSupabase();
    return sb.rpc('get_financial_report_summary', {
      p_session_id: params.sessionId,
      p_service_type: params.serviceType,
      p_all_sessions: params.allSessions,
    });
  },

  async settleOutstandingTransaction(params: {
    transactionId: string;
    amount: number;
    idempotencyKey: string;
  }) {
    const sb = requireSupabase();
    return sb.rpc('settle_outstanding_transaction', {
      p_transaction_id: params.transactionId,
      p_amount: params.amount,
      p_idempotency_key: params.idempotencyKey,
    });
  },

  async editPendingTransaction(params: {
    transactionId: string;
    accountId: string;
    customerName: string | null;
    customerPhone: string | null;
    amount: number;
    notes: string | null;
    reason: string;
    commission: number | null;
  }) {
    const sb = requireSupabase();
    return sb.rpc('edit_pending_transaction_with_commission', {
      p_transaction_id: params.transactionId,
      p_account_id: params.accountId,
      p_customer_name: params.customerName,
      p_customer_phone: params.customerPhone,
      p_amount: params.amount,
      p_notes: params.notes,
      p_reason: params.reason,
      p_commission: params.commission,
    });
  },

  async createTransactionAtomic(params: CreateTransactionRpcParams) {
    const sb = requireSupabase();
    return sb.rpc('create_transaction_atomic', params);
  },

  async cancelTransactionAtomic(transactionId: string, reason: string) {
    const sb = requireSupabase();
    return sb.rpc('cancel_transaction_atomic', {
      p_transaction_id: transactionId,
      p_reason: reason,
    });
  },

  // ---------------------------------------------------------------------------
  // Daily Financial Sessions
  // ---------------------------------------------------------------------------
  async fetchSessions() {
    const sb = requireSupabase();
    return sb
      .from('financial_sessions')
      .select('*, session_opening_balances(*)')
      .order('session_date', { ascending: false });
  },

  async openFinancialSession(params: OpenSessionRpcParams) {
    const sb = requireSupabase();
    return sb.rpc('open_financial_session', params);
  },

  async closeFinancialSessionAndCleanup(params: CloseSessionRpcParams) {
    const sb = requireSupabase();
    return sb.rpc('close_financial_session_and_cleanup', params);
  },

  // ---------------------------------------------------------------------------
  // Ledger & Audit Logs
  // ---------------------------------------------------------------------------
  async fetchLedger(limit = 100) {
    const sb = requireSupabase();
    return sb
      .from('financial_ledger')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
  },
};
