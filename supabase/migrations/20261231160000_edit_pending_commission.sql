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
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_tx public.transactions%ROWTYPE;
  v_new_amount NUMERIC(14,2);
  v_calculated_commission NUMERIC(14,2);
  v_new_commission NUMERIC(14,2);
  v_commission_overridden BOOLEAN;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('edit_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to edit transaction';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 2 THEN
    RAISE EXCEPTION 'Adjustment reason is required';
  END IF;

  SELECT * INTO v_tx
  FROM public.transactions
  WHERE id = p_transaction_id AND company_id = v_company_id
  FOR UPDATE;
  IF v_tx.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;
  IF v_tx.status <> 'not_received_cash' THEN
    RAISE EXCEPTION 'Only pending debt or credit transactions can use this edit flow';
  END IF;
  IF v_tx.transaction_type NOT IN ('withdrawal', 'deposit') THEN
    RAISE EXCEPTION 'Historical transfer transactions cannot be edited';
  END IF;
  IF v_tx.service_type = 'wallet'
     AND NOT EXISTS (
       SELECT 1 FROM public.wallets
       WHERE id = p_account_id AND company_id = v_company_id
     ) THEN
    RAISE EXCEPTION 'Selected wallet does not belong to your company';
  END IF;
  IF v_tx.service_type = 'instapay'
     AND NOT EXISTS (
       SELECT 1 FROM public.instapay_accounts
       WHERE id = p_account_id AND company_id = v_company_id
     ) THEN
    RAISE EXCEPTION 'Selected InstaPay account does not belong to your company';
  END IF;

  v_new_amount := COALESCE(ROUND(p_amount, 2), v_tx.amount);
  IF v_new_amount <= 0 THEN
    RAISE EXCEPTION 'Transaction amount must be positive';
  END IF;

  v_calculated_commission := public.calculate_commission(
    v_company_id,
    v_tx.transaction_type,
    v_new_amount
  );
  IF p_commission IS NOT NULL AND ROUND(p_commission, 2) < 0 THEN
    RAISE EXCEPTION 'Commission cannot be negative';
  END IF;
  v_new_commission := COALESCE(ROUND(p_commission, 2), v_calculated_commission);
  v_commission_overridden := v_new_commission <> v_calculated_commission;

  IF v_commission_overridden AND NOT public.has_permission('override_commission') THEN
    RAISE EXCEPTION 'Unauthorized to override commission';
  END IF;

  UPDATE public.transactions
  SET
    customer_name = NULLIF(trim(COALESCE(p_customer_name, v_tx.customer_name, '')), ''),
    customer_phone = NULLIF(trim(COALESCE(p_customer_phone, v_tx.customer_phone, '')), ''),
    amount = v_new_amount,
    calculated_commission = v_calculated_commission,
    commission = v_new_commission,
    commission_overridden = v_commission_overridden,
    commission_override_reason = CASE
      WHEN v_commission_overridden THEN p_reason
      ELSE NULL
    END,
    notes = p_notes,
    wallet_id = CASE WHEN v_tx.service_type = 'wallet' THEN p_account_id ELSE v_tx.wallet_id END,
    instapay_account_id = CASE WHEN v_tx.service_type = 'instapay' THEN p_account_id ELSE v_tx.instapay_account_id END,
    updated_at = now()
  WHERE id = p_transaction_id;

  INSERT INTO public.transaction_adjustments (
    company_id, transaction_id, field_changed, old_value, new_value,
    reason, adjusted_by
  ) VALUES (
    v_company_id, p_transaction_id, 'pending_amount',
    v_tx.amount::TEXT, v_new_amount::TEXT,
    p_reason, auth.uid()
  );

  IF v_tx.calculated_commission IS DISTINCT FROM v_calculated_commission THEN
    INSERT INTO public.transaction_adjustments (
      company_id, transaction_id, field_changed, old_value, new_value,
      reason, adjusted_by
    ) VALUES (
      v_company_id, p_transaction_id, 'calculated_commission',
      v_tx.calculated_commission::TEXT, v_calculated_commission::TEXT,
      p_reason, auth.uid()
    );
  END IF;

  IF v_tx.commission IS DISTINCT FROM v_new_commission THEN
    INSERT INTO public.transaction_adjustments (
      company_id, transaction_id, field_changed, old_value, new_value,
      reason, adjusted_by
    ) VALUES (
      v_company_id, p_transaction_id, 'commission',
      v_tx.commission::TEXT, v_new_commission::TEXT,
      p_reason, auth.uid()
    );
  END IF;

  IF v_tx.commission_overridden IS DISTINCT FROM v_commission_overridden THEN
    INSERT INTO public.transaction_adjustments (
      company_id, transaction_id, field_changed, old_value, new_value,
      reason, adjusted_by
    ) VALUES (
      v_company_id, p_transaction_id, 'commission_overridden',
      v_tx.commission_overridden::TEXT, v_commission_overridden::TEXT,
      p_reason, auth.uid()
    );
  END IF;

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_company_id, auth.uid(), 'EDIT_PENDING_TRANSACTION',
    'transaction', p_transaction_id,
    jsonb_build_object(
      'old_amount', v_tx.amount,
      'new_amount', v_new_amount,
      'old_calculated_commission', v_tx.calculated_commission,
      'new_calculated_commission', v_calculated_commission,
      'old_commission', v_tx.commission,
      'new_commission', v_new_commission,
      'commission_overridden', v_commission_overridden,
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
SET search_path = public
AS $$
BEGIN
  PERFORM public.edit_pending_transaction_with_commission(
    p_transaction_id,
    p_account_id,
    p_customer_name,
    p_customer_phone,
    p_amount,
    p_notes,
    p_reason,
    NULL
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.edit_pending_transaction_with_commission(
  UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT, NUMERIC
) TO PUBLIC, anon, authenticated, service_role;
