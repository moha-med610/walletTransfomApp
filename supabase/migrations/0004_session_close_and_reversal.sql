-- =============================================================================
-- Tahweel Pay — Money Transfer Management System
-- Migration 0004: Close Financial Session & Transaction Reversal Functions
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Close Financial Day (Reconciliation + Carry-Forward + Lock)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_financial_session(
  p_closing_cash_drawer NUMERIC(14,2),
  p_cash_adjustment_reason TEXT DEFAULT NULL,
  p_account_closings JSONB DEFAULT '[]'::jsonb, -- [{account_type, account_id, closing_balance, adjustment_reason}]
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_session_id UUID;
  v_system_cash NUMERIC(14,2);
  v_cash_diff NUMERIC(14,2);
  v_item JSONB;
  v_acc_type ledger_account_type;
  v_acc_id UUID;
  v_closing NUMERIC(14,2);
  v_system_bal NUMERIC(14,2);
  v_diff NUMERIC(14,2);
  v_reason TEXT;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('manage_sessions') THEN
    RAISE EXCEPTION 'Unauthorized to close financial session';
  END IF;

  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  FOR UPDATE;

  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'No active financial session to close';
  END IF;

  SELECT cash_drawer_balance INTO v_system_cash
  FROM public.companies WHERE id = v_company_id FOR UPDATE;

  v_cash_diff := ROUND(p_closing_cash_drawer, 2) - v_system_cash;

  IF v_cash_diff <> 0 AND (p_cash_adjustment_reason IS NULL OR length(trim(p_cash_adjustment_reason)) < 2) THEN
    RAISE EXCEPTION 'Cash reconciliation adjustment reason is required';
  END IF;

  -- Record closing balance & reconciliation adjustment if needed
  IF v_cash_diff <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, entry_type, account_type, direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, 'adjustment', 'cash_drawer',
      CASE WHEN v_cash_diff >= 0 THEN 'debit' ELSE 'credit' END,
      ABS(v_cash_diff), ROUND(p_closing_cash_drawer, 2),
      'Cash reconciliation: ' || p_cash_adjustment_reason, auth.uid()
    );
  END IF;

  INSERT INTO public.financial_ledger (
    company_id, session_id, entry_type, account_type, direction, amount, balance_after, description, created_by
  ) VALUES (
    v_company_id, v_session_id, 'closing_balance', 'cash_drawer', 'credit',
    ROUND(p_closing_cash_drawer, 2), ROUND(p_closing_cash_drawer, 2),
    'Closing cash drawer balance (carried forward)', auth.uid()
  );

  UPDATE public.companies
  SET cash_drawer_balance = ROUND(p_closing_cash_drawer, 2), updated_at = now()
  WHERE id = v_company_id;

  -- Close account snapshots (do NOT reset balances to zero — carry forward)
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_account_closings, '[]'::jsonb))
  LOOP
    v_acc_type := (v_item->>'account_type')::ledger_account_type;
    v_acc_id := (v_item->>'account_id')::UUID;
    v_closing := ROUND((v_item->>'closing_balance')::NUMERIC, 2);
    v_reason := NULLIF(trim(COALESCE(v_item->>'adjustment_reason', '')), '');

    IF v_acc_type = 'wallet' THEN
      SELECT current_balance INTO v_system_bal FROM public.wallets WHERE id = v_acc_id AND company_id = v_company_id FOR UPDATE;
      v_diff := v_closing - COALESCE(v_system_bal, 0);
      UPDATE public.wallets SET current_balance = v_closing, updated_at = now()
      WHERE id = v_acc_id AND company_id = v_company_id;
    ELSIF v_acc_type = 'instapay' THEN
      SELECT current_balance INTO v_system_bal FROM public.instapay_accounts WHERE id = v_acc_id AND company_id = v_company_id FOR UPDATE;
      v_diff := v_closing - COALESCE(v_system_bal, 0);
      UPDATE public.instapay_accounts SET current_balance = v_closing, updated_at = now()
      WHERE id = v_acc_id AND company_id = v_company_id;
    END IF;

    UPDATE public.session_opening_balances
    SET closing_balance = v_closing,
        reconciliation_adjustment = COALESCE(v_diff, 0),
        adjustment_reason = v_reason
    WHERE session_id = v_session_id
      AND account_id = v_acc_id
      AND account_type = v_acc_type;
  END LOOP;

  -- Lock the session
  UPDATE public.financial_sessions
  SET status = 'closed',
      closing_cash_drawer = ROUND(p_closing_cash_drawer, 2),
      cash_reconciliation_adjustment = v_cash_diff,
      cash_adjustment_reason = p_cash_adjustment_reason,
      closed_by = auth.uid(),
      closed_at = now(),
      notes = COALESCE(p_notes, notes)
  WHERE id = v_session_id;

  INSERT INTO public.audit_logs (company_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_company_id, auth.uid(), 'CLOSE_SESSION', 'financial_session', v_session_id,
    jsonb_build_object('closing_cash', p_closing_cash_drawer, 'cash_diff', v_cash_diff));
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Cancel Transaction Atomically (Full Reversal — Never Hard Delete)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_transaction_atomic(
  p_transaction_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_tx public.transactions%ROWTYPE;
  v_wallet_delta NUMERIC(14,2) := 0;
  v_cash_delta NUMERIC(14,2) := 0;
  v_acc_id UUID;
  v_new_acc_bal NUMERIC(14,2);
  v_new_cash_bal NUMERIC(14,2);
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('cancel_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to cancel transaction';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 2 THEN
    RAISE EXCEPTION 'Cancellation reason is required';
  END IF;

  SELECT * INTO v_tx FROM public.transactions
  WHERE id = p_transaction_id AND company_id = v_company_id FOR UPDATE;

  IF v_tx.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  IF v_tx.status = 'cancelled' THEN
    RAISE EXCEPTION 'Transaction is already cancelled';
  END IF;

  v_acc_id := COALESCE(v_tx.wallet_id, v_tx.instapay_account_id);

  -- Compute exact reversal deltas
  IF v_tx.transaction_type = 'withdrawal' THEN
    v_wallet_delta := -v_tx.amount;
    v_cash_delta := v_tx.amount - v_tx.commission;
  ELSIF v_tx.transaction_type = 'deposit' THEN
    v_wallet_delta := v_tx.amount;
    v_cash_delta := -(v_tx.amount + v_tx.commission);
  ELSE
    v_wallet_delta := v_tx.amount;
    IF v_tx.status = 'received_cash' THEN
      v_cash_delta := -(v_tx.amount + v_tx.commission);
    END IF;
  END IF;

  -- Reverse account balance
  IF v_tx.service_type = 'wallet' THEN
    UPDATE public.wallets SET current_balance = current_balance + v_wallet_delta, updated_at = now()
    WHERE id = v_acc_id RETURNING current_balance INTO v_new_acc_bal;
  ELSE
    UPDATE public.instapay_accounts SET current_balance = current_balance + v_wallet_delta, updated_at = now()
    WHERE id = v_acc_id RETURNING current_balance INTO v_new_acc_bal;
  END IF;

  -- Reverse cash drawer
  IF v_cash_delta <> 0 THEN
    UPDATE public.companies SET cash_drawer_balance = cash_drawer_balance + v_cash_delta, updated_at = now()
    WHERE id = v_company_id RETURNING cash_drawer_balance INTO v_new_cash_bal;

    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_tx.session_id, v_tx.id, 'reversal', 'cash_drawer',
      CASE WHEN v_cash_delta >= 0 THEN 'debit' ELSE 'credit' END,
      ABS(v_cash_delta), v_new_cash_bal, 'Reversal: ' || p_reason, auth.uid()
    );
  END IF;

  INSERT INTO public.financial_ledger (
    company_id, session_id, transaction_id, entry_type, account_type, account_id,
    direction, amount, balance_after, description, created_by
  ) VALUES (
    v_company_id, v_tx.session_id, v_tx.id, 'reversal',
    v_tx.service_type::TEXT::ledger_account_type, v_acc_id,
    CASE WHEN v_wallet_delta >= 0 THEN 'debit' ELSE 'credit' END,
    ABS(v_wallet_delta), v_new_acc_bal, 'Reversal: ' || p_reason, auth.uid()
  );

  INSERT INTO public.transaction_status_history (
    company_id, transaction_id, old_status, new_status, changed_by, reason
  ) VALUES (
    v_company_id, v_tx.id, v_tx.status, 'cancelled', auth.uid(), p_reason
  );

  UPDATE public.transactions
  SET status = 'cancelled', updated_at = now()
  WHERE id = v_tx.id;

  INSERT INTO public.audit_logs (company_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_company_id, auth.uid(), 'CANCEL_TRANSACTION', 'transaction', v_tx.id,
    jsonb_build_object('reason', p_reason, 'amount', v_tx.amount));
END;
$$;
