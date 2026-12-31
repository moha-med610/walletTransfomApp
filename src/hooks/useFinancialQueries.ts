import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { isSupabaseConfigured } from '../lib/supabase';
import { supabaseApi } from '../services/supabaseApi';
import { financialService } from '../services/financialService';
import { FinancialReportSummary, ServiceType } from '../domain/types';

export const financeQueryKeys = {
  wallets: ['wallets'] as const,
  instapay: ['instapay'] as const,
  transactions: ['transactions'] as const,
  sessions: ['sessions'] as const,
  ledger: ['ledger'] as const,
  financialReport: ['financial-report-summary'] as const,
};

const financialReportSummarySchema = z.object({
  cash_in: z.number().finite(),
  cash_out: z.number().finite(),
  total_withdrawals: z.number().finite(),
  total_deposits: z.number().finite(),
  transaction_count: z.number().int().nonnegative(),
  withdrawal_commissions: z.number().finite(),
  deposit_commissions: z.number().finite(),
  total_commissions: z.number().finite(),
  total_debt: z.number().finite(),
  debt_count: z.number().int().nonnegative(),
  total_credit: z.number().finite(),
  credit_count: z.number().int().nonnegative(),
});

export function useFinancialReportSummaryQuery(params: {
  sessionId: string | null;
  serviceType: ServiceType | null;
  allSessions: boolean;
  enabled?: boolean;
}) {
  return useQuery<FinancialReportSummary>({
    queryKey: [
      ...financeQueryKeys.financialReport,
      params.sessionId,
      params.serviceType,
      params.allSessions,
    ],
    queryFn: async () => {
      const { data, error } = await supabaseApi.fetchFinancialReportSummary({
        sessionId: params.sessionId,
        serviceType: params.serviceType,
        allSessions: params.allSessions,
      });
      if (error) throw error;
      const summary = financialReportSummarySchema.parse(data);
      return {
        cashIn: summary.cash_in,
        cashOut: summary.cash_out,
        totalWithdrawals: summary.total_withdrawals,
        totalDeposits: summary.total_deposits,
        transactionCount: summary.transaction_count,
        withdrawalCommissions: summary.withdrawal_commissions,
        depositCommissions: summary.deposit_commissions,
        totalCommissions: summary.total_commissions,
        totalDebt: summary.total_debt,
        debtCount: summary.debt_count,
        totalCredit: summary.total_credit,
        creditCount: summary.credit_count,
      };
    },
    enabled: (params.enabled ?? true) && isSupabaseConfigured,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
  });
}

export function useCreateTransactionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: financialService.createTransaction,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: financeQueryKeys.transactions });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.wallets });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.instapay });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.ledger });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.financialReport });
      void qc.invalidateQueries({ queryKey: ['outstanding-summary'] });
      void qc.invalidateQueries({ queryKey: ['outstanding-transactions'] });
    },
  });
}


export interface OutstandingTransactionItem {
  id: string;
  company_id: string;
  service_type: 'wallet' | 'instapay';
  transaction_type: 'withdrawal' | 'deposit';
  status: 'not_received_cash';
  classification: 'debt' | 'credit';
  customer_name: string | null;
  customer_phone: string | null;
  amount: number;
  settled_amount: number;
  remaining_amount: number;
  commission: number;
  original_transaction_date: string;
  received_at: string | null;
  notes: string | null;
  wallet_id: string | null;
  instapay_account_id: string | null;
  account_name: string | null;
  account_number: string | null;
}

export interface OutstandingPage {
  items: OutstandingTransactionItem[];
  total_amount: number;
  count: number;
  limit: number;
  offset: number;
}

const outstandingPageSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    company_id: z.string(),
    service_type: z.enum(['wallet', 'instapay']),
    transaction_type: z.enum(['withdrawal', 'deposit']),
    status: z.literal('not_received_cash'),
    classification: z.enum(['debt', 'credit']),
    customer_name: z.string().nullable(),
    customer_phone: z.string().nullable(),
    amount: z.number().finite(),
    settled_amount: z.number().finite(),
    remaining_amount: z.number().finite(),
    commission: z.number().finite(),
    original_transaction_date: z.string(),
    received_at: z.string().nullable(),
    notes: z.string().nullable(),
    wallet_id: z.string().nullable(),
    instapay_account_id: z.string().nullable(),
    account_name: z.string().nullable(),
    account_number: z.string().nullable(),
  })),
  total_amount: z.number().finite(),
  count: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

const outstandingSummarySchema = z.object({
  debt: z.object({
    total_amount: z.number().finite(),
    count: z.number().int().nonnegative(),
  }),
  credit: z.object({
    total_amount: z.number().finite(),
    count: z.number().int().nonnegative(),
  }),
});

export function useOutstandingSummaryQuery(companyId: string, enabled = true) {
  return useQuery({
    queryKey: ['outstanding-summary', companyId],
    queryFn: async () => {
      const { data, error } = await supabaseApi.fetchOutstandingSummary();
      if (error) throw error;
      return outstandingSummarySchema.parse(data);
    },
    enabled: enabled && Boolean(companyId) && isSupabaseConfigured,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
  });
}

export function useOutstandingTransactionsQuery(params: {
  companyId: string;
  kind: 'debt' | 'credit';
  search: string;
  accountId: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  sort: 'newest' | 'oldest';
}) {
  return useInfiniteQuery({
    queryKey: ['outstanding-transactions', params.companyId, params],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await supabaseApi.fetchOutstandingTransactions({
        kind: params.kind,
        search: params.search,
        accountId: params.accountId,
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
        sort: params.sort,
        limit: 20,
        offset: pageParam,
      });
      if (error) throw error;
      return outstandingPageSchema.parse(data);
    },
    getNextPageParam: (lastPage) =>
      lastPage.offset + lastPage.items.length < lastPage.count
        ? lastPage.offset + lastPage.items.length
        : undefined,
    enabled: Boolean(params.companyId) && isSupabaseConfigured,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
  });
}

export function useSettleOutstandingTransactionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      transactionId: string;
      amount: number;
      idempotencyKey: string;
    }) => financialService.settleOutstandingTransaction(params),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['outstanding-summary'] });
      void qc.invalidateQueries({ queryKey: ['outstanding-transactions'] });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.transactions });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.ledger });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.wallets });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.instapay });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.sessions });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.financialReport });
    },
  });
}

export function useEditPendingTransactionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      transactionId: string;
      accountId: string;
      customerName: string | null;
      customerPhone: string | null;
      amount: number;
      notes: string | null;
      reason: string;
      commission: number | null;
    }) => {
      const { error } = await supabaseApi.editPendingTransaction(params);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['outstanding-summary'] });
      void qc.invalidateQueries({ queryKey: ['outstanding-transactions'] });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.transactions });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.ledger });
      void qc.invalidateQueries({ queryKey: financeQueryKeys.financialReport });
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
      void qc.invalidateQueries({ queryKey: financeQueryKeys.financialReport });
      void qc.invalidateQueries({ queryKey: ['outstanding-summary'] });
      void qc.invalidateQueries({ queryKey: ['outstanding-transactions'] });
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
