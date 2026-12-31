DO $test$
DECLARE
  v_user_a UUID := gen_random_uuid();
  v_user_b UUID := gen_random_uuid();
  v_company_a UUID := gen_random_uuid();
  v_company_b UUID := gen_random_uuid();
  v_session_a UUID := gen_random_uuid();
  v_session_b UUID := gen_random_uuid();
  v_wallet_a UUID := gen_random_uuid();
  v_wallet_b UUID := gen_random_uuid();
  v_transaction_a UUID;
  v_transaction_b UUID;
  v_summary JSONB;
  v_rejected BOOLEAN := FALSE;
BEGIN
  BEGIN
    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES
      (
        v_user_a, 'authenticated', 'authenticated',
        'isolation-a-' || v_user_a::TEXT || '@example.invalid',
        '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
        '{"full_name":"Isolation A"}'::JSONB, now(), now()
      ),
      (
        v_user_b, 'authenticated', 'authenticated',
        'isolation-b-' || v_user_b::TEXT || '@example.invalid',
        '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
        '{"full_name":"Isolation B"}'::JSONB, now(), now()
      );
    INSERT INTO public.companies (id, name, owner_id, phone, email, cash_drawer_balance)
    VALUES
      (v_company_a, 'Isolation A', v_user_a, '01000000000', 'isolation-a-company@example.invalid', 1000),
      (v_company_b, 'Isolation B', v_user_b, '01000000001', 'isolation-b-company@example.invalid', 2000);
    INSERT INTO public.company_members (company_id, user_id, role_id)
    SELECT v_company_a, v_user_a, id FROM public.roles WHERE code = 'owner';
    INSERT INTO public.company_members (company_id, user_id, role_id)
    SELECT v_company_b, v_user_b, id FROM public.roles WHERE code = 'owner';
    INSERT INTO public.financial_sessions (
      id, company_id, session_date, opening_cash_drawer, opened_by
    ) VALUES
      (v_session_a, v_company_a, CURRENT_DATE, 1000, v_user_a),
      (v_session_b, v_company_b, CURRENT_DATE, 2000, v_user_b);
    INSERT INTO public.wallets (
      id, company_id, name, provider, phone_number, opening_balance, current_balance
    ) VALUES
      (v_wallet_a, v_company_a, 'Wallet A', 'Other', '01000000000', 1000, 1000),
      (v_wallet_b, v_company_b, 'Wallet B', 'Other', '01000000001', 2000, 2000);

    PERFORM set_config('request.jwt.claim.sub', v_user_b::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_user_b::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );
    v_transaction_b := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_b, 'Company B customer', '01000000001',
      100, 'not_received_cash', NULL, NULL, NULL, NULL
    );

    PERFORM set_config('request.jwt.claim.sub', v_user_a::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_user_a::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );
    v_transaction_a := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_a, 'Company A customer', '01000000000',
      50, 'not_received_cash', NULL, NULL, NULL, NULL
    );
    v_summary := public.get_financial_balance_summary();
    IF jsonb_array_length(v_summary->'wallets') <> 1
       OR (v_summary->>'outstanding_debt_amount')::NUMERIC <> 50
       OR NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(v_summary->'wallets') AS account(value)
         WHERE account.value->>'account_id' = v_wallet_a::TEXT
       ) THEN
      RAISE EXCEPTION 'Financial summary crossed company boundaries';
    END IF;

    BEGIN
      PERFORM public.settle_outstanding_transaction(v_transaction_b);
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Transaction not found' THEN
        v_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_rejected
       OR (SELECT status FROM public.transactions WHERE id = v_transaction_b) <> 'not_received_cash'
       OR (SELECT status FROM public.transactions WHERE id = v_transaction_a) <> 'not_received_cash' THEN
      RAISE EXCEPTION 'Cross-company settlement was not safely rejected';
    END IF;

    RAISE EXCEPTION 'ROLLBACK_COMPANY_ISOLATION_FIXTURE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_COMPANY_ISOLATION_FIXTURE' THEN
      RAISE;
    END IF;
  END;

  RAISE NOTICE 'PASS: financial summaries and settlement enforce company isolation';
END;
$test$;
