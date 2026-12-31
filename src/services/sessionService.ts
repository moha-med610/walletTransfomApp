import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { supabaseApi } from './supabaseApi';
import { getTodayCairoISO } from '../utils/format';
import { workspaceService } from './workspaceService';

export interface SessionOpResult {
  ok: boolean;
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

/**
 * Unified Daily Financial Session Service (Phase 6):
 * - When Supabase is configured: calls the atomic financial-session RPCs.
 * - Fails closed when Supabase is not configured.
 */
export const sessionService = {
  async openSession(payload: {
    openingCashDrawer: number;
    accountOpenings: { accountId: string; accountType: 'wallet' | 'instapay'; openingBalance: number }[];
    notes?: string;
  }): Promise<SessionOpResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { ok: false, error: 'Supabase is not configured. Financial sessions are unavailable.' };
    }

    const { error } = await supabaseApi.openFinancialSession({
      p_session_date: getTodayCairoISO(),
      p_opening_cash_drawer: payload.openingCashDrawer,
      p_account_openings: payload.accountOpenings.map((ao) => ({
        account_type: ao.accountType,
        account_id: ao.accountId,
        opening_balance: ao.openingBalance,
      })),
      p_notes: payload.notes ?? null,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    const warning = await refreshWorkspaceWarning();
    return { ok: true, warning };
  },

  async closeSession(payload: {
    sessionId: string;
    closingCashDrawer: number;
    cashAdjustmentReason?: string;
    accountClosings: { accountId: string; accountType: 'wallet' | 'instapay'; closingBalance: number; adjustmentReason?: string }[];
    notes?: string;
  }): Promise<SessionOpResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { ok: false, error: 'Supabase is not configured. Financial sessions are unavailable.' };
    }

    const { error } = await supabaseApi.closeFinancialSessionAndCleanup({
      p_session_id: payload.sessionId,
      p_closing_cash_drawer: payload.closingCashDrawer,
      p_cash_adjustment_reason: payload.cashAdjustmentReason ?? null,
      p_account_closings: payload.accountClosings.map((c) => ({
        account_type: c.accountType,
        account_id: c.accountId,
        closing_balance: c.closingBalance,
        adjustment_reason: c.adjustmentReason ?? null,
      })),
      p_notes: payload.notes ?? null,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    const warning = await refreshWorkspaceWarning();
    return { ok: true, warning };
  },
};
