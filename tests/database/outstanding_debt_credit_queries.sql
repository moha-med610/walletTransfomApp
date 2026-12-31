DO $test$
DECLARE
  v_user_id UUID := gen_random_uuid();
  v_company_id UUID := gen_random_uuid();
  v_session_id UUID := gen_random_uuid();
  v_wallet_id UUID := gen_random_uuid();
  v_debt_id UUID;
  v_credit_id UUID;
  v_role_id UUID;
  v_summary JSONB;
  v_debt_page JSONB;
  v_credit_page JSONB;
BEGIN
  BEGIN
    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      v_user_id, 'authenticated', 'authenticated',
      'outstanding-rpc-' || v_user_id::TEXT || '@example.invalid',
      '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
      '{"full_name":"Outstanding RPC test"}'::JSONB, now(), now()
    );

    SELECT id INTO v_role_id FROM public.roles WHERE code = 'owner';
    INSERT INTO public.companies (
      id, name, owner_id, phone, email, cash_drawer_balance
    ) VALUES (
      v_company_id, 'Outstanding RPC test', v_user_id, '01000000000',
      'outstanding-rpc-company-' || v_user_id::TEXT || '@example.invalid', 3000
    );
    INSERT INTO public.company_members (company_id, user_id, role_id)
    VALUES (v_company_id, v_user_id, v_role_id);
    INSERT INTO public.financial_sessions (
      id, company_id, session_date, opening_cash_drawer, opened_by
    ) VALUES (
      v_session_id, v_company_id, CURRENT_DATE, 3000, v_user_id
    );
    INSERT INTO public.wallets (
      id, company_id, name, provider, phone_number, opening_balance, current_balance
    ) VALUES (
      v_wallet_id, v_company_id, 'Outstanding test wallet', 'Other',
      '01000000000', 5000, 5000
    );

    PERFORM set_config('request.jwt.claim.sub', v_user_id::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_user_id::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );
    v_debt_id := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_id, 'Debt customer', '01000000000',
      1000, 'not_received_cash', NULL, NULL, NULL, NULL
    );
    v_credit_id := public.create_transaction_atomic(
      'wallet', 'deposit', v_wallet_id, 'Ajel customer', '01000000001',
      400, 'not_received_cash', NULL, NULL, NULL, NULL
    );

    v_summary := public.get_outstanding_summary();
    v_debt_page := public.get_outstanding_transactions(
      'debt', NULL, NULL, NULL, NULL, 'newest', 20, 0
    );
    v_credit_page := public.get_outstanding_transactions(
      'credit', NULL, NULL, NULL, NULL, 'newest', 20, 0
    );

    IF v_debt_id IS NULL OR v_credit_id IS NULL
       OR (v_summary->'debt'->>'total_amount')::NUMERIC <> 1000
       OR (v_summary->'debt'->>'count')::INTEGER <> 1
       OR (v_summary->'credit'->>'total_amount')::NUMERIC <> 400
       OR (v_summary->'credit'->>'count')::INTEGER <> 1
       OR (v_debt_page->>'total_amount')::NUMERIC <> 1000
       OR (v_debt_page->>'count')::INTEGER <> 1
       OR (v_debt_page->'items'->0->>'id')::UUID <> v_debt_id
       OR (v_debt_page->'items'->0->>'transaction_type') <> 'withdrawal'
       OR (v_debt_page->'items'->0->>'remaining_amount')::NUMERIC <> 1000
       OR (v_credit_page->>'total_amount')::NUMERIC <> 400
       OR (v_credit_page->>'count')::INTEGER <> 1
       OR (v_credit_page->'items'->0->>'id')::UUID <> v_credit_id
       OR (v_credit_page->'items'->0->>'transaction_type') <> 'deposit'
       OR (v_credit_page->'items'->0->>'remaining_amount')::NUMERIC <> 400 THEN
      RAISE EXCEPTION 'Debt and credit totals or details did not match their pending transactions';
    END IF;

    RAISE EXCEPTION 'ROLLBACK_OUTSTANDING_RPC_FIXTURE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_OUTSTANDING_RPC_FIXTURE' THEN
      RAISE;
    END IF;
  END;

  RAISE NOTICE 'PASS: pending withdrawals and deposits appear with matching summary totals';
END;
$test$;
