import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock('../../src/lib/supabase', () => ({
  requireSupabase: () => ({ rpc }),
}));

import { supabaseApi } from '../../src/services/supabaseApi';

describe('transaction creation RPC contract', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('creates a pending withdrawal through create_transaction_atomic', async () => {
    const params = {
      p_service_type: 'wallet' as const,
      p_transaction_type: 'withdrawal' as const,
      p_account_id: 'wallet-id',
      p_customer_name: 'Debt customer',
      p_customer_phone: '01012345678',
      p_amount: 1000,
      p_status: 'not_received_cash' as const,
      p_override_commission: null,
      p_override_reason: null,
      p_notes: null,
      p_idempotency_key: 'debt-create-12345678',
    };

    await supabaseApi.createTransactionAtomic(params);

    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('create_transaction_atomic', params);
  });

  it('closes and cleans up a session without a report manifest', async () => {
    const params = {
      p_session_id: 'session-id',
      p_closing_cash_drawer: 1200,
      p_cash_adjustment_reason: null,
      p_account_closings: [],
      p_notes: null,
    };

    await supabaseApi.closeFinancialSessionAndCleanup(params);

    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('close_financial_session_and_cleanup', params);
  });
});
