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

  async fetchPendingTransfers() {
    const sb = requireSupabase();
    return sb
      .from('transactions')
      .select('*')
      .eq('status', 'not_received_cash')
      .order('original_transaction_date', { ascending: true });
  },

  async createTransactionAtomic(params: CreateTransactionRpcParams) {
    const sb = requireSupabase();
    return sb.rpc('create_transaction_atomic', params);
  },

  async markTransferReceived(transactionId: string) {
    const sb = requireSupabase();
    return sb.rpc('mark_transfer_received', { p_transaction_id: transactionId });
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

  async closeFinancialSession(params: CloseSessionRpcParams) {
    const sb = requireSupabase();
    return sb.rpc('close_financial_session', params);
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
