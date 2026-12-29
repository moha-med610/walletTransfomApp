import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured } from '../lib/supabase';
import { supabaseApi } from '../services/supabaseApi';
import { financialService } from '../services/financialService';

export const financeQueryKeys = {
  wallets: ['wallets'] as const,
  instapay: ['instapay'] as const,
  transactions: ['transactions'] as const,
  pendingTransfers: ['transactions', 'pending'] as const,
  sessions: ['sessions'] as const,
  ledger: ['ledger'] as const,
};

export function useCreateTransactionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: financialService.createTransaction,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: financeQueryKeys.transactions });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.wallets });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.instapay });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.ledger });
    },
  });
}

export function useMarkTransferReceivedMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: financialService.markTransferReceived,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: financeQueryKeys.transactions });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.ledger });
    },
  });
}

export function useCancelTransactionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      financialService.cancelTransaction(id, reason),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: financeQueryKeys.transactions });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.wallets });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.instapay });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.ledger });
    },
  });
}

export function useLedgerQuery(enabled = true) {
  return useQuery({
    queryKey: financeQueryKeys.ledger,
    queryFn: async () => {
      const { data, error } = await supabaseApi.fetchLedger(1000);
      if (error) throw error;
      return data ?? [];
    },
    enabled: enabled && isSupabaseConfigured,
  });
}
