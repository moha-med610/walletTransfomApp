import { ServiceType, TransactionStatus, TransactionType } from '../domain/types';

export interface CreateTransactionRpcParams {
  p_service_type: ServiceType;
  p_transaction_type: TransactionType;
  p_account_id: string;
  p_customer_name: string | null;
  p_customer_phone: string | null;
  p_amount: number;
  p_status?: TransactionStatus | null;
  p_override_commission?: number | null;
  p_override_reason?: string | null;
  p_notes?: string | null;
  p_idempotency_key: string;
}

export interface OpenSessionRpcParams {
  p_session_date: string; // YYYY-MM-DD
  p_opening_cash_drawer: number;
  p_account_openings: {
    account_type: 'wallet' | 'instapay';
    account_id: string;
    opening_balance: number;
  }[];
  p_notes?: string | null;
}

export interface CloseSessionRpcParams {
  p_session_id: string;
  p_closing_cash_drawer: number;
  p_cash_adjustment_reason?: string | null;
  p_account_closings: {
    account_type: 'wallet' | 'instapay';
    account_id: string;
    closing_balance: number;
    adjustment_reason?: string | null;
  }[];
  p_notes?: string | null;
}

export interface BootstrapWorkspaceRpcParams {
  p_account_type: 'company' | 'individual';
  p_company_name: string;
  p_owner_name: string;
  p_phone: string;
  p_email: string;
}
