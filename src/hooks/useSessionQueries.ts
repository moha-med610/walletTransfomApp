import { useMutation, useQueryClient } from '@tanstack/react-query';
import { sessionService } from '../services/sessionService';
import { financeQueryKeys } from './useFinancialQueries';

export function useOpenSessionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: sessionService.openSession,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: financeQueryKeys.sessions });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.wallets });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.instapay });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.ledger });
    },
  });
}

export function useCloseSessionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: sessionService.closeSession,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: financeQueryKeys.sessions });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.wallets });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.instapay });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.ledger });
    },
  });
}
