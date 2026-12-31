-- Remove wallet debt reservations from transaction validation and reserve debt
-- only against the cash drawer.

CREATE OR REPLACE FUNCTION public.create_transaction_atomic(
  p_service_type public.service_type,
  p_transaction_type public.transaction_type,
  p_account_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_amount NUMERIC(14,2),
  p_status public.transaction_status DEFAULT NULL,
  p_override_commission NUMERIC(14,2) DEFAULT NULL,
  p_override_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_user_id UUID := auth.uid();
  v_session_id UUID;
  v_existing_id UUID;
  v_transaction_id UUID;
  v_calculated_commission NUMERIC(14,2);
  v_commission NUMERIC(14,2);
  v_status public.transaction_status;
  v_account_balance NUMERIC(14,2);
  v_outstanding_debt NUMERIC(14,2);
  v_cash_balance NUMERIC(14,2);
  v_account_delta NUMERIC(14,2) := 0;
  v_cash_delta NUMERIC(14,2) := 0;
  v_overridden BOOLEAN := FALSE;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('create_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to create transaction';
  END IF;
  IF p_transaction_type NOT IN ('withdrawal', 'deposit') THEN
    RAISE EXCEPTION 'Transfer transactions are no longer supported';
  END IF;
  IF p_amount IS NULL OR ROUND(p_amount, 2) <= 0 THEN
    RAISE EXCEPTION 'Transaction amount must be positive';
  END IF;
  IF p_override_commission IS NOT NULL AND ROUND(p_override_commission, 2) < 0 THEN
    RAISE EXCEPTION 'Commission cannot be negative';
  END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('received_cash', 'not_received_cash') THEN
    RAISE EXCEPTION 'Invalid transaction status';
  END IF;

  PERFORM 1 FROM public.companies WHERE id = v_company_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Company not found';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id
    FROM public.transactions
    WHERE company_id = v_company_id
      AND idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  LIMIT 1;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Please open a new financial day before creating transactions.';
  END IF;

  v_calculated_commission := public.calculate_commission(
    v_company_id, p_transaction_type, ROUND(p_amount, 2)
  );
  v_commission := v_calculated_commission;
  IF p_override_commission IS NOT NULL
     AND ROUND(p_override_commission, 2) <> v_calculated_commission THEN
    IF NOT public.has_permission('override_commission') THEN
      RAISE EXCEPTION 'Unauthorized to override commission';
    END IF;
    IF p_override_reason IS NULL OR length(trim(p_override_reason)) < 2 THEN
      RAISE EXCEPTION 'Override reason is required';
    END IF;
    v_commission := ROUND(p_override_commission, 2);
    v_overridden := TRUE;
  END IF;
  v_status := COALESCE(p_status, 'received_cash'::public.transaction_status);

  IF v_status = 'not_received_cash' THEN
    IF p_transaction_type = 'withdrawal' THEN
      v_account_delta := ROUND(p_amount, 2);
    ELSE
      v_account_delta := -ROUND(p_amount, 2);
    END IF;
  ELSIF p_transaction_type = 'withdrawal' THEN
    v_account_delta := ROUND(p_amount, 2);
    v_cash_delta := -(ROUND(p_amount, 2) - v_commission);
  ELSE
    v_account_delta := -ROUND(p_amount, 2);
    v_cash_delta := ROUND(p_amount, 2) + v_commission;
  END IF;

  SELECT cash_drawer_balance INTO v_cash_balance
  FROM public.companies
  WHERE id = v_company_id;

  SELECT COALESCE(SUM(amount - settled_amount), 0) INTO v_outstanding_debt
  FROM public.transactions
  WHERE company_id = v_company_id
    AND classification = 'debt'
    AND transaction_type = 'withdrawal'
    AND status = 'not_received_cash'
    AND amount > settled_amount;

  IF p_service_type = 'wallet' THEN
    SELECT current_balance INTO v_account_balance
    FROM public.wallets
    WHERE id = p_account_id AND company_id = v_company_id
    FOR UPDATE;
    IF v_account_balance IS NULL THEN
      RAISE EXCEPTION 'Wallet not found in your company';
    END IF;
  ELSE
    SELECT current_balance INTO v_account_balance
    FROM public.instapay_accounts
    WHERE id = p_account_id AND company_id = v_company_id
    FOR UPDATE;
    IF v_account_balance IS NULL THEN
      RAISE EXCEPTION 'InstaPay account not found in your company';
    END IF;
  END IF;

  -- Wallet availability is always the actual wallet balance.
  IF v_account_balance + v_account_delta < 0 THEN
    RAISE EXCEPTION 'Insufficient available account balance';
  END IF;

  IF v_status = 'not_received_cash' AND p_transaction_type = 'withdrawal' THEN
    v_outstanding_debt := v_outstanding_debt + ROUND(p_amount, 2);
  END IF;

  -- Pending or completed transactions may not spend below active drawer debt
  -- reservations. Credit transactions do not add any drawer reservation.
  IF v_cash_balance + v_cash_delta - v_outstanding_debt < 0 THEN
    RAISE EXCEPTION 'Insufficient available cash drawer balance';
  END IF;

  IF v_account_delta <> 0 THEN
    IF p_service_type = 'wallet' THEN
      UPDATE public.wallets
      SET current_balance = v_account_balance + v_account_delta, updated_at = now()
      WHERE id = p_account_id;
    ELSE
      UPDATE public.instapay_accounts
      SET current_balance = v_account_balance + v_account_delta, updated_at = now()
      WHERE id = p_account_id;
    END IF;
  END IF;

  IF v_cash_delta <> 0 THEN
    UPDATE public.companies
    SET cash_drawer_balance = v_cash_balance + v_cash_delta, updated_at = now()
    WHERE id = v_company_id;
  END IF;

  INSERT INTO public.transactions (
    company_id, session_id, received_session_id, service_type, transaction_type,
    wallet_id, instapay_account_id, customer_name, customer_phone,
    amount, calculated_commission, commission, commission_overridden,
    commission_override_reason, status, original_transaction_date, received_at,
    notes, idempotency_key, created_by
  ) VALUES (
    v_company_id, v_session_id,
    CASE WHEN v_status = 'received_cash' THEN v_session_id ELSE NULL END,
    p_service_type, p_transaction_type,
    CASE WHEN p_service_type = 'wallet' THEN p_account_id ELSE NULL END,
    CASE WHEN p_service_type = 'instapay' THEN p_account_id ELSE NULL END,
    NULLIF(trim(COALESCE(p_customer_name, '')), ''),
    NULLIF(trim(COALESCE(p_customer_phone, '')), ''),
    ROUND(p_amount, 2), v_calculated_commission, v_commission, v_overridden,
    CASE WHEN v_overridden THEN p_override_reason ELSE NULL END,
    v_status, now(),
    CASE WHEN v_status = 'received_cash' THEN now() ELSE NULL END,
    p_notes, p_idempotency_key, v_user_id
  ) RETURNING id INTO v_transaction_id;

  INSERT INTO public.transaction_status_history (
    company_id, transaction_id, old_status, new_status, changed_by
  ) VALUES (
    v_company_id, v_transaction_id, NULL, v_status, v_user_id
  );

  IF v_overridden THEN
    INSERT INTO public.transaction_adjustments (
      company_id, transaction_id, field_changed, old_value, new_value,
      reason, adjusted_by
    ) VALUES (
      v_company_id, v_transaction_id, 'commission',
      v_calculated_commission::TEXT, v_commission::TEXT,
      p_override_reason, v_user_id
    );
  END IF;

  IF v_account_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type, account_id,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_transaction_id,
      p_transaction_type::TEXT::public.ledger_entry_type,
      p_service_type::TEXT::public.ledger_account_type, p_account_id,
      CASE WHEN v_account_delta > 0 THEN 'debit'::public.ledger_direction
           ELSE 'credit'::public.ledger_direction END,
      ABS(v_account_delta), v_account_balance + v_account_delta,
      CASE WHEN v_status = 'not_received_cash'
           THEN 'Pending transaction account movement'
           ELSE 'Completed account movement for ' || p_transaction_type::TEXT END,
      v_user_id
    );
  END IF;

  IF v_cash_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_transaction_id,
      p_transaction_type::TEXT::public.ledger_entry_type, 'cash_drawer',
      CASE WHEN v_cash_delta > 0 THEN 'debit'::public.ledger_direction
           ELSE 'credit'::public.ledger_direction END,
      ABS(v_cash_delta), v_cash_balance + v_cash_delta,
      'Completed cash drawer movement for ' || p_transaction_type::TEXT,
      v_user_id
    );
  END IF;

  IF v_status = 'received_cash' AND v_commission > 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_transaction_id,
      'commission', 'commission_revenue', 'credit'::public.ledger_direction,
      v_commission, 'Commission earned on completed ' || p_transaction_type::TEXT,
      v_user_id
    );
  END IF;

  RETURN v_transaction_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_transaction_atomic(
  public.service_type, public.transaction_type, UUID, TEXT, TEXT, NUMERIC,
  public.transaction_status, NUMERIC, TEXT, TEXT, TEXT
) TO authenticated;

NOTIFY pgrst, 'reload schema';
