-- =============================================================================
-- Tahweel Pay — Money Transfer Management System
-- Migration 0003: Secure Atomic Financial PostgreSQL Functions
-- All financial balance mutations run inside SECURITY DEFINER transactions
-- with row-level locks (FOR UPDATE) to prevent race conditions.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Centralized Server-Side Commission Calculator
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calculate_commission(
  p_company_id UUID,
  p_transaction_type transaction_type,
  p_amount NUMERIC(14,2)
)
RETURNS NUMERIC(14,2)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cfg JSONB;
  v_below_threshold NUMERIC(14,2) := 1000.00;
  v_below_fee NUMERIC(14,2) := 5.00;
  v_step_amount NUMERIC(14,2) := 1000.00;
  v_step_fee NUMERIC(14,2) := 10.00;
  v_free_above NUMERIC(14,2) := 500.00;
  v_fee_at_or_below NUMERIC(14,2) := 5.00;
  v_transfer_flat NUMERIC(14,2) := 0.00;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN 0.00;
  END IF;

  SELECT config INTO v_cfg
  FROM public.commission_rules
  WHERE company_id = p_company_id
    AND transaction_type = p_transaction_type
    AND is_active = TRUE
  LIMIT 1;

  IF p_transaction_type = 'withdrawal' THEN
    IF v_cfg IS NOT NULL THEN
      v_below_threshold := COALESCE((v_cfg->>'belowThresholdAmount')::NUMERIC, 1000);
      v_below_fee := COALESCE((v_cfg->>'belowThresholdFee')::NUMERIC, 5);
      v_step_amount := GREATEST(1, COALESCE((v_cfg->>'stepAmount')::NUMERIC, 1000));
      v_step_fee := COALESCE((v_cfg->>'stepFee')::NUMERIC, 10);
    END IF;
    IF p_amount < v_below_threshold THEN
      RETURN ROUND(v_below_fee, 2);
    END IF;
    RETURN ROUND(CEIL(p_amount / v_step_amount) * v_step_fee, 2);

  ELSIF p_transaction_type = 'deposit' THEN
    IF v_cfg IS NOT NULL THEN
      v_free_above := COALESCE((v_cfg->>'freeAboveAmount')::NUMERIC, 500);
      v_fee_at_or_below := COALESCE((v_cfg->>'feeAtOrBelow')::NUMERIC, 5);
    END IF;
    IF p_amount > v_free_above THEN
      RETURN 0.00;
    END IF;
    RETURN ROUND(v_fee_at_or_below, 2);

  ELSE
    IF v_cfg IS NOT NULL THEN
      v_transfer_flat := COALESCE((v_cfg->>'defaultFlatFee')::NUMERIC, 0);
    END IF;
    RETURN ROUND(v_transfer_flat, 2);
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Open Financial Day (Immutable Opening Balance Snapshot)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.open_financial_session(
  p_session_date DATE,
  p_opening_cash_drawer NUMERIC(14,2),
  p_account_openings JSONB, -- [{account_type, account_id, opening_balance}]
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_session_id UUID;
  v_item JSONB;
  v_acc_type ledger_account_type;
  v_acc_id UUID;
  v_opening NUMERIC(14,2);
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('manage_sessions') THEN
    RAISE EXCEPTION 'Unauthorized to open financial session';
  END IF;

  IF EXISTS (SELECT 1 FROM public.financial_sessions WHERE company_id = v_company_id AND status = 'open') THEN
    RAISE EXCEPTION 'An active financial session is already open';
  END IF;

  INSERT INTO public.financial_sessions (
    company_id, session_date, status, opening_cash_drawer, opened_by, notes
  ) VALUES (
    v_company_id, p_session_date, 'open', ROUND(p_opening_cash_drawer, 2), auth.uid(), p_notes
  ) RETURNING id INTO v_session_id;

  UPDATE public.companies
  SET cash_drawer_balance = ROUND(p_opening_cash_drawer, 2), updated_at = now()
  WHERE id = v_company_id;

  INSERT INTO public.financial_ledger (
    company_id, session_id, entry_type, account_type, direction, amount, balance_after, description, created_by
  ) VALUES (
    v_company_id, v_session_id, 'opening_balance', 'cash_drawer', 'debit',
    ROUND(p_opening_cash_drawer, 2), ROUND(p_opening_cash_drawer, 2),
    'Opening cash drawer balance', auth.uid()
  );

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_account_openings, '[]'::jsonb))
  LOOP
    v_acc_type := (v_item->>'account_type')::ledger_account_type;
    v_acc_id := (v_item->>'account_id')::UUID;
    v_opening := ROUND((v_item->>'opening_balance')::NUMERIC, 2);

    INSERT INTO public.session_opening_balances (
      company_id, session_id, account_type, account_id, opening_balance
    ) VALUES (
      v_company_id, v_session_id, v_acc_type, v_acc_id, v_opening
    );

    IF v_acc_type = 'wallet' THEN
      UPDATE public.wallets SET opening_balance = v_opening, current_balance = v_opening, updated_at = now()
      WHERE id = v_acc_id AND company_id = v_company_id;
    ELSIF v_acc_type = 'instapay' THEN
      UPDATE public.instapay_accounts SET opening_balance = v_opening, current_balance = v_opening, updated_at = now()
      WHERE id = v_acc_id AND company_id = v_company_id;
    END IF;

    INSERT INTO public.financial_ledger (
      company_id, session_id, entry_type, account_type, account_id, direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, 'opening_balance', v_acc_type, v_acc_id, 'debit',
      v_opening, v_opening, 'Opening account balance snapshot', auth.uid()
    );
  END LOOP;

  INSERT INTO public.audit_logs (company_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_company_id, auth.uid(), 'OPEN_SESSION', 'financial_session', v_session_id,
    jsonb_build_object('session_date', p_session_date, 'opening_cash', p_opening_cash_drawer));

  RETURN v_session_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Create Transaction Atomically (Idempotent + Active Session Enforced)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_transaction_atomic(
  p_service_type service_type,
  p_transaction_type transaction_type,
  p_account_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_amount NUMERIC(14,2),
  p_status transaction_status DEFAULT NULL,
  p_override_commission NUMERIC(14,2) DEFAULT NULL,
  p_override_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_session_id UUID;
  v_existing_id UUID;
  v_calc_comm NUMERIC(14,2);
  v_final_comm NUMERIC(14,2);
  v_overridden BOOLEAN := FALSE;
  v_final_status transaction_status;
  v_tx_id UUID;
  v_wallet_bal NUMERIC(14,2);
  v_cash_bal NUMERIC(14,2);
  v_wallet_delta NUMERIC(14,2) := 0;
  v_cash_delta NUMERIC(14,2) := 0;
  v_received_at TIMESTAMPTZ := NULL;
  v_received_session_id UUID := NULL;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('create_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to create transaction';
  END IF;

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id FROM public.transactions WHERE idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  -- Require active financial session
  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  LIMIT 1;

  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Please open a new financial day before creating transactions.';
  END IF;

  -- Server-side commission calculation
  v_calc_comm := public.calculate_commission(v_company_id, p_transaction_type, ROUND(p_amount, 2));
  v_final_comm := v_calc_comm;

  IF p_override_commission IS NOT NULL AND ROUND(p_override_commission, 2) <> v_calc_comm THEN
    IF NOT public.has_permission('override_commission') THEN
      RAISE EXCEPTION 'Unauthorized to override commission';
    END IF;
    IF p_override_reason IS NULL OR length(trim(p_override_reason)) < 2 THEN
      RAISE EXCEPTION 'Override reason is required';
    END IF;
    v_final_comm := ROUND(p_override_commission, 2);
    v_overridden := TRUE;
  END IF;

  -- Determine status
  IF p_transaction_type = 'transfer' THEN
    v_final_status := COALESCE(p_status, 'received_cash');
    IF v_final_status NOT IN ('received_cash', 'not_received_cash') THEN
      RAISE EXCEPTION 'Invalid transfer status';
    END IF;
  ELSIF p_transaction_type IN ('withdrawal', 'deposit') THEN
    v_final_status := CASE
      WHEN p_status = 'not_received_cash' THEN 'not_received_cash'::transaction_status
      ELSE 'completed'::transaction_status
    END;
  ELSE
    v_final_status := 'completed';
  END IF;

  IF v_final_status IN ('received_cash', 'completed') THEN
    v_received_at := now();
    v_received_session_id := v_session_id;
  END IF;

  -- Lock & validate company cash drawer
  SELECT cash_drawer_balance INTO v_cash_bal
  FROM public.companies WHERE id = v_company_id FOR UPDATE;

  -- Calculate financial deltas
  IF p_transaction_type = 'withdrawal' THEN
    IF v_final_status <> 'not_received_cash' THEN
      v_wallet_delta := ROUND(p_amount, 2);
      v_cash_delta := -(ROUND(p_amount, 2) - v_final_comm);
    END IF;
  ELSIF p_transaction_type = 'deposit' THEN
    IF v_final_status <> 'not_received_cash' THEN
      v_wallet_delta := -ROUND(p_amount, 2);
      v_cash_delta := ROUND(p_amount, 2) + v_final_comm;
    END IF;
  ELSE
    v_wallet_delta := -ROUND(p_amount, 2);
    IF v_final_status = 'received_cash' THEN
      v_cash_delta := ROUND(p_amount, 2) + v_final_comm;
    END IF;
  END IF;

  -- Lock & update account balance
  IF p_service_type = 'wallet' THEN
    SELECT current_balance INTO v_wallet_bal
    FROM public.wallets WHERE id = p_account_id AND company_id = v_company_id FOR UPDATE;
    IF v_wallet_bal IS NULL THEN RAISE EXCEPTION 'Wallet not found'; END IF;
    IF (v_wallet_bal + v_wallet_delta) < 0 THEN RAISE EXCEPTION 'Insufficient wallet balance'; END IF;
    UPDATE public.wallets SET current_balance = v_wallet_bal + v_wallet_delta, updated_at = now()
    WHERE id = p_account_id;
  ELSE
    SELECT current_balance INTO v_wallet_bal
    FROM public.instapay_accounts WHERE id = p_account_id AND company_id = v_company_id FOR UPDATE;
    IF v_wallet_bal IS NULL THEN RAISE EXCEPTION 'InstaPay account not found'; END IF;
    IF (v_wallet_bal + v_wallet_delta) < 0 THEN RAISE EXCEPTION 'Insufficient InstaPay balance'; END IF;
    UPDATE public.instapay_accounts SET current_balance = v_wallet_bal + v_wallet_delta, updated_at = now()
    WHERE id = p_account_id;
  END IF;

  IF (v_cash_bal + v_cash_delta) < 0 THEN
    RAISE EXCEPTION 'Insufficient cash drawer balance';
  END IF;

  UPDATE public.companies
  SET cash_drawer_balance = v_cash_bal + v_cash_delta, updated_at = now()
  WHERE id = v_company_id;

  -- Insert transaction (DB CHECK constraint enforces customer fields on transfer only)
  INSERT INTO public.transactions (
    company_id, session_id, received_session_id, service_type, transaction_type,
    wallet_id, instapay_account_id, customer_name, customer_phone,
    amount, calculated_commission, commission, commission_overridden, commission_override_reason,
    status, original_transaction_date, received_at, notes, idempotency_key, created_by
  ) VALUES (
    v_company_id, v_session_id, v_received_session_id, p_service_type, p_transaction_type,
    CASE WHEN p_service_type = 'wallet' THEN p_account_id ELSE NULL END,
    CASE WHEN p_service_type = 'instapay' THEN p_account_id ELSE NULL END,
    NULLIF(trim(COALESCE(p_customer_name, '')), ''),
    NULLIF(trim(COALESCE(p_customer_phone, '')), ''),
    ROUND(p_amount, 2), v_calc_comm, v_final_comm, v_overridden, p_override_reason,
    v_final_status, now(), v_received_at, p_notes, p_idempotency_key, auth.uid()
  ) RETURNING id INTO v_tx_id;

  -- Status history
  INSERT INTO public.transaction_status_history (
    company_id, transaction_id, old_status, new_status, changed_by
  ) VALUES (v_company_id, v_tx_id, NULL, v_final_status, auth.uid());

  -- Commission override adjustment record
  IF v_overridden THEN
    INSERT INTO public.transaction_adjustments (
      company_id, transaction_id, field_changed, old_value, new_value, reason, adjusted_by
    ) VALUES (
      v_company_id, v_tx_id, 'commission', v_calc_comm::TEXT, v_final_comm::TEXT,
      p_override_reason, auth.uid()
    );
  END IF;

  -- Immutable ledger entries
  IF v_wallet_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type, account_id,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_tx_id, p_transaction_type::TEXT::ledger_entry_type,
      p_service_type::TEXT::ledger_account_type, p_account_id,
      CASE WHEN v_wallet_delta >= 0 THEN 'debit' ELSE 'credit' END,
      ABS(v_wallet_delta), v_wallet_bal + v_wallet_delta,
      'Account movement for ' || p_transaction_type::TEXT, auth.uid()
    );
  END IF;

  IF v_cash_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_tx_id, p_transaction_type::TEXT::ledger_entry_type,
      'cash_drawer',
      CASE WHEN v_cash_delta >= 0 THEN 'debit' ELSE 'credit' END,
      ABS(v_cash_delta), v_cash_bal + v_cash_delta,
      'Cash drawer movement for ' || p_transaction_type::TEXT, auth.uid()
    );
  END IF;

  IF v_final_comm > 0 AND v_final_status IN ('received_cash', 'completed') THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_tx_id, 'commission', 'commission_revenue',
      'credit', v_final_comm, 'Commission earned', auth.uid()
    );
  END IF;

  RETURN v_tx_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Mark Pending Transfer as Received Cash (Preserves Original Date)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_transfer_received(p_transaction_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_session_id UUID;
  v_tx public.transactions%ROWTYPE;
  v_cash_bal NUMERIC(14,2);
  v_cash_delta NUMERIC(14,2);
BEGIN
  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  LIMIT 1;

  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Please open a new financial day before marking transfers received.';
  END IF;

  SELECT * INTO v_tx FROM public.transactions
  WHERE id = p_transaction_id AND company_id = v_company_id FOR UPDATE;

  IF v_tx.id IS NULL OR v_tx.status <> 'not_received_cash' THEN
    RAISE EXCEPTION 'Transaction is not a pending transfer';
  END IF;

  v_cash_delta := v_tx.amount + v_tx.commission;

  SELECT cash_drawer_balance INTO v_cash_bal
  FROM public.companies WHERE id = v_company_id FOR UPDATE;

  UPDATE public.companies
  SET cash_drawer_balance = v_cash_bal + v_cash_delta, updated_at = now()
  WHERE id = v_company_id;

  -- Preserve original_transaction_date; record actual received_at & received_session_id
  UPDATE public.transactions
  SET status = 'received_cash',
      received_at = now(),
      received_session_id = v_session_id,
      updated_at = now()
  WHERE id = p_transaction_id;

  INSERT INTO public.transaction_status_history (
    company_id, transaction_id, old_status, new_status, changed_by, reason
  ) VALUES (
    v_company_id, p_transaction_id, 'not_received_cash', 'received_cash', auth.uid(),
    'Cash received from customer'
  );

  INSERT INTO public.financial_ledger (
    company_id, session_id, transaction_id, entry_type, account_type,
    direction, amount, balance_after, description, created_by
  ) VALUES (
    v_company_id, v_session_id, p_transaction_id, 'transfer', 'cash_drawer',
    'debit', v_cash_delta, v_cash_bal + v_cash_delta,
    'Pending transfer cash received', auth.uid()
  );

  IF v_tx.commission > 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, description, created_by
    ) VALUES (
      v_company_id, v_session_id, p_transaction_id, 'commission', 'commission_revenue',
      'credit', v_tx.commission, 'Commission realized on received transfer', auth.uid()
    );
  END IF;
END;
$$;
