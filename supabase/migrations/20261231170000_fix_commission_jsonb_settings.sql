CREATE OR REPLACE FUNCTION public.save_commission_rules(
  p_withdrawal JSONB,
  p_deposit JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_user_id UUID := auth.uid();
  v_withdrawal JSONB;
  v_deposit JSONB;
  v_key TEXT;
  v_numeric NUMERIC;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('manage_commissions') THEN
    RAISE EXCEPTION 'Unauthorized to manage commission rules';
  END IF;
  IF jsonb_typeof(p_withdrawal) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_deposit) IS DISTINCT FROM 'object'
     OR (p_withdrawal = '{}'::JSONB AND p_deposit = '{}'::JSONB) THEN
    RAISE EXCEPTION 'Invalid commission configuration patch';
  END IF;
  IF p_withdrawal - ARRAY[
       'belowThresholdAmount', 'belowThresholdFee', 'stepAmount', 'stepFee'
     ] <> '{}'::JSONB
     OR p_deposit - ARRAY['freeAboveAmount', 'feeAtOrBelow'] <> '{}'::JSONB THEN
    RAISE EXCEPTION 'Unknown commission configuration field';
  END IF;
  IF EXISTS (
       SELECT 1 FROM jsonb_each(p_withdrawal) AS setting(key, value)
       WHERE jsonb_typeof(setting.value) IS DISTINCT FROM 'number'
     )
     OR EXISTS (
       SELECT 1 FROM jsonb_each(p_deposit) AS setting(key, value)
       WHERE jsonb_typeof(setting.value) IS DISTINCT FROM 'number'
     ) THEN
    RAISE EXCEPTION 'Commission values must be JSON numbers';
  END IF;

  PERFORM 1
  FROM public.companies
  WHERE id = v_company_id
  FOR UPDATE;

  SELECT config INTO v_withdrawal
  FROM public.commission_rules
  WHERE company_id = v_company_id
    AND transaction_type = 'withdrawal'
  FOR UPDATE;
  v_withdrawal :=
    '{"belowThresholdAmount":1000,"belowThresholdFee":5,"stepAmount":1000,"stepFee":10}'::JSONB
    || COALESCE(v_withdrawal, '{}'::JSONB)
    || p_withdrawal;

  SELECT config INTO v_deposit
  FROM public.commission_rules
  WHERE company_id = v_company_id
    AND transaction_type = 'deposit'
  FOR UPDATE;
  v_deposit :=
    '{"freeAboveAmount":500,"feeAtOrBelow":5}'::JSONB
    || COALESCE(v_deposit, '{}'::JSONB)
    || p_deposit;

  IF jsonb_typeof(v_withdrawal->'belowThresholdAmount') IS DISTINCT FROM 'number'
     OR jsonb_typeof(v_withdrawal->'belowThresholdFee') IS DISTINCT FROM 'number'
     OR jsonb_typeof(v_withdrawal->'stepAmount') IS DISTINCT FROM 'number'
     OR jsonb_typeof(v_withdrawal->'stepFee') IS DISTINCT FROM 'number'
     OR jsonb_typeof(v_deposit->'freeAboveAmount') IS DISTINCT FROM 'number'
     OR jsonb_typeof(v_deposit->'feeAtOrBelow') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Commission configuration must contain numeric values';
  END IF;
  IF (v_withdrawal->>'belowThresholdAmount')::NUMERIC <= 0
     OR (v_withdrawal->>'belowThresholdFee')::NUMERIC < 0
     OR (v_withdrawal->>'stepAmount')::NUMERIC <= 0
     OR (v_withdrawal->>'stepFee')::NUMERIC < 0
     OR (v_deposit->>'freeAboveAmount')::NUMERIC < 0
     OR (v_deposit->>'feeAtOrBelow')::NUMERIC < 0
     OR (v_withdrawal->>'belowThresholdAmount')::NUMERIC > 999999999999.99
     OR (v_withdrawal->>'belowThresholdFee')::NUMERIC > 999999999999.99
     OR (v_withdrawal->>'stepAmount')::NUMERIC > 999999999999.99
     OR (v_withdrawal->>'stepFee')::NUMERIC > 999999999999.99
     OR (v_deposit->>'freeAboveAmount')::NUMERIC > 999999999999.99
     OR (v_deposit->>'feeAtOrBelow')::NUMERIC > 999999999999.99 THEN
    RAISE EXCEPTION 'Commission value is outside the supported range';
  END IF;

  FOREACH v_key IN ARRAY ARRAY[
    'belowThresholdAmount', 'belowThresholdFee', 'stepAmount', 'stepFee'
  ]
  LOOP
    v_numeric := ROUND((v_withdrawal->>v_key)::NUMERIC, 2);
    v_withdrawal := jsonb_set(v_withdrawal, ARRAY[v_key], to_jsonb(v_numeric), FALSE);
  END LOOP;
  FOREACH v_key IN ARRAY ARRAY['freeAboveAmount', 'feeAtOrBelow']
  LOOP
    v_numeric := ROUND((v_deposit->>v_key)::NUMERIC, 2);
    v_deposit := jsonb_set(v_deposit, ARRAY[v_key], to_jsonb(v_numeric), FALSE);
  END LOOP;

  IF p_withdrawal <> '{}'::JSONB THEN
    INSERT INTO public.commission_rules (company_id, transaction_type, config, updated_by)
    VALUES (v_company_id, 'withdrawal', v_withdrawal, v_user_id)
    ON CONFLICT (company_id, transaction_type) DO UPDATE
      SET config = EXCLUDED.config,
          is_active = TRUE,
          updated_by = EXCLUDED.updated_by,
          updated_at = now();
  END IF;
  IF p_deposit <> '{}'::JSONB THEN
    INSERT INTO public.commission_rules (company_id, transaction_type, config, updated_by)
    VALUES (v_company_id, 'deposit', v_deposit, v_user_id)
    ON CONFLICT (company_id, transaction_type) DO UPDATE
      SET config = EXCLUDED.config,
          is_active = TRUE,
          updated_by = EXCLUDED.updated_by,
          updated_at = now();
  END IF;

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, metadata
  ) VALUES (
    v_company_id, v_user_id, 'UPDATE_COMMISSION_RULES',
    'commission_rules',
    jsonb_build_object('withdrawal_patch', p_withdrawal, 'deposit_patch', p_deposit)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.save_commission_rules(
  p_withdrawal JSONB,
  p_deposit JSONB,
  p_transfer JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_user_id UUID := auth.uid();
  v_transfer JSONB;
BEGIN
  IF jsonb_typeof(p_transfer) IS DISTINCT FROM 'object'
     OR (SELECT COUNT(*) FROM jsonb_object_keys(p_transfer)) <> 1
     OR p_transfer - ARRAY['defaultFlatFee'] <> '{}'::JSONB
     OR jsonb_typeof(p_transfer->'defaultFlatFee') IS DISTINCT FROM 'number'
     OR (p_transfer->>'defaultFlatFee')::NUMERIC < 0
     OR (p_transfer->>'defaultFlatFee')::NUMERIC > 999999999999.99 THEN
    RAISE EXCEPTION 'Invalid transfer commission configuration';
  END IF;

  PERFORM public.save_commission_rules(p_withdrawal, p_deposit);

  SELECT config INTO v_transfer
  FROM public.commission_rules
  WHERE company_id = v_company_id
    AND transaction_type = 'transfer'
  FOR UPDATE;
  v_transfer := COALESCE(v_transfer, '{}'::JSONB) || p_transfer;

  INSERT INTO public.commission_rules (company_id, transaction_type, config, updated_by)
  VALUES (
    v_company_id,
    'transfer',
    v_transfer,
    v_user_id
  )
  ON CONFLICT (company_id, transaction_type) DO UPDATE
    SET config = EXCLUDED.config,
        is_active = TRUE,
        updated_by = EXCLUDED.updated_by,
        updated_at = now();

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, metadata
  ) VALUES (
    v_company_id, v_user_id, 'UPDATE_COMMISSION_RULES',
    'commission_rules',
    jsonb_build_object('transaction_types', ARRAY['withdrawal', 'deposit', 'transfer'])
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_commission_rules(JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_commission_rules(JSONB, JSONB) TO authenticated;
REVOKE ALL ON FUNCTION public.save_commission_rules(JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_commission_rules(JSONB, JSONB, JSONB) TO authenticated;
