-- Protect pending debt and credit edits from partial settlement violations and
-- keep wallet/drawer movements consistent with the transaction classification.

CREATE OR REPLACE FUNCTION public.edit_pending_transaction_with_commission(
  p_transaction_id UUID,
  p_account_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_amount NUMERIC(14,2),
  p_notes TEXT,
  p_reason TEXT,
  p_commission NUMERIC(14,2)
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_user_id UUID := auth.uid();
  v_session_id UUID;
  v_transaction public.transactions%ROWTYPE;
  v_new_amount NUMERIC(14,2);
  v_calculated_commission NUMERIC(14,2);
  v_new_commission NUMERIC(14,2);
  v_overridden BOOLEAN;
  v_old_account_id UUID;
  v_old_balance NUMERIC(14,2);
  v_account_delta NUMERIC(14,2);
  v_cash_balance NUMERIC(14,2);
  v_outstanding_debt NUMERIC(14,2);
  v_account_type public.ledger_account_type;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('edit_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to edit transaction';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 2 THEN
    RAISE EXCEPTION 'Adjustment reason is required';
  END IF;

  PERFORM 1 FROM public.companies WHERE id = v_company_id FOR UPDATE;
  SELECT cash_drawer_balance INTO v_cash_balance
  FROM public.companies WHERE id = v_company_id;
  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  LIMIT 1;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Open a financial day before adjusting an account balance';
  END IF;

  SELECT * INTO v_transaction
  FROM public.transactions
  WHERE id = p_transaction_id AND company_id = v_company_id
  FOR UPDATE;
  IF v_transaction.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;
  IF v_transaction.status <> 'not_received_cash'
     OR v_transaction.transaction_type NOT IN ('withdrawal', 'deposit') THEN
    RAISE EXCEPTION 'Only pending debt or credit transactions can use this edit flow';
  END IF;

  v_new_amount := COALESCE(ROUND(p_amount, 2), v_transaction.amount);
  IF v_new_amount <= 0 THEN
    RAISE EXCEPTION 'Transaction amount must be positive';
  END IF;
  IF v_new_amount < v_transaction.settled_amount THEN
    RAISE EXCEPTION 'Edited amount cannot be less than the amount already settled';
  END IF;

  v_old_account_id := COALESCE(v_transaction.wallet_id, v_transaction.instapay_account_id);
  IF v_old_account_id IS DISTINCT FROM p_account_id
     AND v_transaction.settled_amount > 0 THEN
    RAISE EXCEPTION 'Account cannot be changed after a partial settlement';
  END IF;

  IF v_transaction.service_type = 'wallet' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.wallets
      WHERE id = p_account_id AND company_id = v_company_id
    ) THEN
      RAISE EXCEPTION 'Selected wallet does not belong to your company';
    END IF;
    v_account_type := 'wallet';
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM public.instapay_accounts
      WHERE id = p_account_id AND company_id = v_company_id
    ) THEN
      RAISE EXCEPTION 'Selected InstaPay account does not belong to your company';
    END IF;
    v_account_type := 'instapay';
  END IF;

  IF v_transaction.transaction_type = 'withdrawal' THEN
    SELECT COALESCE(SUM(amount - settled_amount), 0) INTO v_outstanding_debt
    FROM public.transactions
    WHERE company_id = v_company_id
      AND classification = 'debt'
      AND transaction_type = 'withdrawal'
      AND status = 'not_received_cash'
      AND id <> p_transaction_id
      AND amount > settled_amount;
    v_outstanding_debt := v_outstanding_debt
      + v_new_amount - v_transaction.settled_amount;
    IF v_cash_balance - v_outstanding_debt < 0 THEN
      RAISE EXCEPTION 'Insufficient available cash drawer balance for this edit';
    END IF;
  END IF;

  v_calculated_commission := public.calculate_commission(
    v_company_id, v_transaction.transaction_type, v_new_amount
  );
  IF p_commission IS NOT NULL AND ROUND(p_commission, 2) < 0 THEN
    RAISE EXCEPTION 'Commission cannot be negative';
  END IF;
  v_new_commission := COALESCE(ROUND(p_commission, 2), v_calculated_commission);
  v_overridden := v_new_commission <> v_calculated_commission;
  IF v_overridden AND NOT public.has_permission('override_commission') THEN
    RAISE EXCEPTION 'Unauthorized to override commission';
  END IF;

  IF v_transaction.service_type = 'wallet' THEN
    SELECT current_balance INTO v_old_balance
    FROM public.wallets
    WHERE id = v_old_account_id AND company_id = v_company_id
    FOR UPDATE;
  ELSE
    SELECT current_balance INTO v_old_balance
    FROM public.instapay_accounts
    WHERE id = v_old_account_id AND company_id = v_company_id
    FOR UPDATE;
  END IF;
  IF v_old_balance IS NULL THEN
    RAISE EXCEPTION 'Transaction account not found';
  END IF;

  IF v_old_account_id = p_account_id THEN
    IF v_transaction.transaction_type = 'withdrawal' THEN
      v_account_delta := v_new_amount - v_transaction.amount;
    ELSE
      v_account_delta := v_transaction.amount - v_new_amount;
    END IF;
  ELSE
    IF v_transaction.transaction_type = 'withdrawal' THEN
      v_account_delta := v_new_amount;
    ELSE
      v_account_delta := v_transaction.amount - v_new_amount;
    END IF;
  END IF;

  IF v_old_account_id <> p_account_id THEN
    IF v_transaction.service_type = 'wallet' THEN
      UPDATE public.wallets
      SET current_balance = v_old_balance +
        CASE WHEN v_transaction.transaction_type = 'withdrawal'
          THEN -v_transaction.amount ELSE v_transaction.amount END,
        updated_at = now()
      WHERE id = v_old_account_id;
      UPDATE public.wallets
      SET current_balance = current_balance +
        CASE WHEN v_transaction.transaction_type = 'withdrawal'
          THEN v_new_amount ELSE -v_new_amount END,
        updated_at = now()
      WHERE id = p_account_id;
    ELSE
      UPDATE public.instapay_accounts
      SET current_balance = v_old_balance +
        CASE WHEN v_transaction.transaction_type = 'withdrawal'
          THEN -v_transaction.amount ELSE v_transaction.amount END,
        updated_at = now()
      WHERE id = v_old_account_id;
      UPDATE public.instapay_accounts
      SET current_balance = current_balance +
        CASE WHEN v_transaction.transaction_type = 'withdrawal'
          THEN v_new_amount ELSE -v_new_amount END,
        updated_at = now()
      WHERE id = p_account_id;
    END IF;
  ELSIF v_account_delta <> 0 THEN
    IF v_transaction.service_type = 'wallet' THEN
      UPDATE public.wallets
      SET current_balance = v_old_balance +
        CASE WHEN v_transaction.transaction_type = 'withdrawal'
          THEN v_account_delta ELSE v_account_delta END,
        updated_at = now()
      WHERE id = p_account_id;
    ELSE
      UPDATE public.instapay_accounts
      SET current_balance = v_old_balance +
        CASE WHEN v_transaction.transaction_type = 'withdrawal'
          THEN v_account_delta ELSE v_account_delta END,
        updated_at = now()
      WHERE id = p_account_id;
    END IF;
  END IF;

  UPDATE public.transactions
  SET customer_name = NULLIF(trim(COALESCE(p_customer_name, v_transaction.customer_name, '')), ''),
      customer_phone = NULLIF(trim(COALESCE(p_customer_phone, v_transaction.customer_phone, '')), ''),
      amount = v_new_amount,
      calculated_commission = v_calculated_commission,
      commission = v_new_commission,
      commission_overridden = v_overridden,
      commission_override_reason = CASE WHEN v_overridden THEN p_reason ELSE NULL END,
      notes = p_notes,
      wallet_id = CASE WHEN v_transaction.service_type = 'wallet' THEN p_account_id ELSE v_transaction.wallet_id END,
      instapay_account_id = CASE WHEN v_transaction.service_type = 'instapay' THEN p_account_id ELSE v_transaction.instapay_account_id END,
      updated_at = now()
  WHERE id = p_transaction_id;

  INSERT INTO public.transaction_adjustments (
    company_id, transaction_id, field_changed, old_value, new_value,
    reason, adjusted_by
  ) VALUES (
    v_company_id, p_transaction_id, 'pending_amount',
    v_transaction.amount::TEXT, v_new_amount::TEXT,
    p_reason, v_user_id
  );

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_company_id, v_user_id, 'EDIT_PENDING_TRANSACTION',
    'transaction', p_transaction_id,
    jsonb_build_object(
      'old_amount', v_transaction.amount,
      'new_amount', v_new_amount,
      'account_id', p_account_id,
      'reason', p_reason
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.edit_pending_transaction(
  p_transaction_id UUID,
  p_account_id UUID,
  p_customer_name TEXT DEFAULT NULL,
  p_customer_phone TEXT DEFAULT NULL,
  p_amount NUMERIC(14,2) DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.edit_pending_transaction_with_commission(
    p_transaction_id, p_account_id, p_customer_name, p_customer_phone,
    p_amount, p_notes, p_reason, NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.edit_pending_transaction_with_commission(
  UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT, NUMERIC
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_pending_transaction_with_commission(
  UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT, NUMERIC
) TO authenticated;

REVOKE ALL ON FUNCTION public.edit_pending_transaction(
  UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_pending_transaction(
  UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT
) TO authenticated;

NOTIFY pgrst, 'reload schema';
