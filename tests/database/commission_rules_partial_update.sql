DO $test$
DECLARE
  v_user_id UUID := gen_random_uuid();
  v_company_id UUID := gen_random_uuid();
  v_session_id UUID := gen_random_uuid();
  v_wallet_id UUID := gen_random_uuid();
  v_historical_tx UUID;
  v_new_tx UUID;
  v_commission NUMERIC(14,2);
  v_config JSONB;
BEGIN
  BEGIN
    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      v_user_id, 'authenticated', 'authenticated',
      'commission-rules-' || v_user_id::TEXT || '@example.invalid',
      '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
      '{"full_name":"Commission rules test"}'::JSONB, now(), now()
    );

    INSERT INTO public.companies (id, name, owner_id, phone, email, cash_drawer_balance)
    VALUES (
      v_company_id, 'Commission rules test', v_user_id, '01000000000',
      'commission-rules-company-' || v_user_id::TEXT || '@example.invalid', 5000
    );
    INSERT INTO public.company_members (company_id, user_id, role_id)
    SELECT v_company_id, v_user_id, id FROM public.roles WHERE code = 'owner';
    INSERT INTO public.financial_sessions (
      id, company_id, session_date, opening_cash_drawer, opened_by
    ) VALUES (v_session_id, v_company_id, CURRENT_DATE, 5000, v_user_id);
    INSERT INTO public.wallets (
      id, company_id, name, provider, phone_number, opening_balance, current_balance
    ) VALUES (
      v_wallet_id, v_company_id, 'Commission rules wallet', 'Other',
      '01000000000', 1000, 1000
    );
    INSERT INTO public.commission_rules (
      company_id, transaction_type, config, updated_by
    ) VALUES (
      v_company_id, 'transfer', '{"defaultFlatFee":25}'::JSONB, v_user_id
    );

    PERFORM set_config('request.jwt.claim.sub', v_user_id::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_user_id::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );
    PERFORM public.save_commission_rules(
      '{"belowThresholdAmount":1000,"belowThresholdFee":7,"stepAmount":1000,"stepFee":10}'::JSONB,
      '{"freeAboveAmount":700,"feeAtOrBelow":6}'::JSONB
    );

    v_historical_tx := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_id, 'Historic customer', '01000000000',
      1000, 'received_cash', NULL, NULL, NULL, NULL
    );
    PERFORM public.save_commission_rules('{"stepFee":15}'::JSONB, '{}'::JSONB);

    SELECT config INTO v_config
    FROM public.commission_rules
    WHERE company_id = v_company_id AND transaction_type = 'withdrawal';
    IF jsonb_typeof(v_config->'stepFee') <> 'number'
       OR (v_config->>'stepFee')::NUMERIC <> 15
       OR (v_config->>'belowThresholdFee')::NUMERIC <> 7
       OR (
         SELECT config FROM public.commission_rules
         WHERE company_id = v_company_id AND transaction_type = 'deposit'
       ) <> '{"freeAboveAmount":700,"feeAtOrBelow":6}'::JSONB
       OR (
         SELECT config FROM public.commission_rules
         WHERE company_id = v_company_id AND transaction_type = 'transfer'
       ) IS DISTINCT FROM '{"defaultFlatFee":25}'::JSONB
       OR (SELECT commission FROM public.transactions WHERE id = v_historical_tx) <> 10
       OR public.calculate_commission(v_company_id, 'withdrawal', 1000) <> 15 THEN
      RAISE EXCEPTION 'Partial commission update changed unrelated or historical values';
    END IF;

    v_new_tx := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_id, 'New customer', '01000000000',
      1000, 'received_cash', NULL, NULL, NULL, NULL
    );
    SELECT commission INTO v_commission
    FROM public.transactions WHERE id = v_new_tx;
    IF v_commission <> 15 THEN
      RAISE EXCEPTION 'New transaction did not use the updated commission rule';
    END IF;

    PERFORM public.save_commission_rules('{"stepFee":20}'::JSONB, '{}'::JSONB);
    SELECT config INTO v_config
    FROM public.commission_rules
    WHERE company_id = v_company_id AND transaction_type = 'withdrawal';
    IF jsonb_typeof(v_config->'stepFee') <> 'number'
       OR (v_config->>'stepFee')::NUMERIC <> 20
       OR (SELECT config FROM public.commission_rules
           WHERE company_id = v_company_id AND transaction_type = 'deposit')
          <> '{"freeAboveAmount":700,"feeAtOrBelow":6}'::JSONB
       OR public.calculate_commission(v_company_id, 'withdrawal', 1000) <> 20 THEN
      RAISE EXCEPTION 'Repeated partial commission update failed';
    END IF;

    RAISE EXCEPTION 'ROLLBACK_COMMISSION_RULES_FIXTURE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_COMMISSION_RULES_FIXTURE' THEN
      RAISE;
    END IF;
  END;

  RAISE NOTICE 'PASS: partial numeric commission updates, preserved rules, and historical commissions';
END;
$test$;
