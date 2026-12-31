import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { supabaseApi } from './supabaseApi';
import { workspaceService } from './workspaceService';
import { ServiceType, TransactionStatus, TransactionType } from '../domain/types';

export interface FinancialOpResult {
  ok: boolean;
  id?: string;
  error?: string;
  warning?: string;
}

async function refreshWorkspaceWarning(): Promise<string | undefined> {
  try {
    await workspaceService.refreshCurrent();
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function createFinancialIdempotencyKey(): string {
  return `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Unified Financial Operations Service (Phase 5):
 * - When Supabase is configured: executes atomic PostgreSQL RPCs with idempotency keys,
 *   row-level locking, and immutable ledger writes.
 * - Fails closed when Supabase is not configured.
 */
export const financialService = {
  async createTransaction(payload: {
    serviceType: ServiceType;
    transactionType: TransactionType;
    accountId: string;
    customerName: string | null;
    customerPhone: string | null;
    amount: number;
    calculatedCommission: number;
    commission: number;
    commissionOverridden: boolean;
    commissionOverrideReason?: string | null;
    status: TransactionStatus;
    notes?: string | null;
    idempotencyKey?: string;
  }): Promise<FinancialOpResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { ok: false, error: 'Supabase is not configured. Transactions are unavailable.' };
    }

    const { data, error } = await supabaseApi.createTransactionAtomic({
      p_service_type: payload.serviceType,
      p_transaction_type: payload.transactionType,
      p_account_id: payload.accountId,
      p_customer_name: payload.customerName,
      p_customer_phone: payload.customerPhone,
      p_amount: payload.amount,
      p_status: payload.status,
      p_override_commission: payload.commissionOverridden ? payload.commission : null,
      p_override_reason: payload.commissionOverridden ? payload.commissionOverrideReason ?? null : null,
      p_notes: payload.notes ?? null,
      p_idempotency_key: payload.idempotencyKey ?? createFinancialIdempotencyKey(),
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    const warning = await refreshWorkspaceWarning();
    return { ok: true, id: typeof data === 'string' ? data : undefined, warning };
  },

  async settleOutstandingTransaction(params: {
    transactionId: string;
    amount: number;
    idempotencyKey: string;
  }): Promise<FinancialOpResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { ok: false, error: 'Supabase is not configured. Settlement is unavailable.' };
    }

    const { error } = await supabaseApi.settleOutstandingTransaction(params);
    if (error) {
      return { ok: false, error: error.message };
    }

    const warning = await refreshWorkspaceWarning();
    return { ok: true, id: params.transactionId, warning };
  },

  async cancelTransaction(transactionId: string, reason: string): Promise<FinancialOpResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { ok: false, error: 'Supabase is not configured. Transactions are unavailable.' };
    }

    const { error } = await supabaseApi.cancelTransactionAtomic(transactionId, reason);
    if (error) {
      return { ok: false, error: error.message };
    }

    const warning = await refreshWorkspaceWarning();
    return { ok: true, id: transactionId, warning };
  },
};
