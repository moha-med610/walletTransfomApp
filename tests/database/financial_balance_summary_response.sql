DO $test$
DECLARE
  v_user_id UUID := gen_random_uuid();
  v_company_id UUID := gen_random_uuid();
  v_session_id UUID := gen_random_uuid();
  v_wallet_id UUID := gen_random_uuid();
  v_transaction_id UUID;
  v_role_id UUID;
  v_summary JSONB;
  v_wallet JSONB;
BEGIN
  BEGIN
    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      v_user_id, 'authenticated', 'authenticated',
      'balance-summary-' || v_user_id::TEXT || '@example.invalid',
      '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
      '{"full_name":"Balance summary test"}'::JSONB, now(), now()
    );

    SELECT id INTO v_role_id FROM public.roles WHERE code = 'owner';
    INSERT INTO public.companies (
      id, name, owner_id, phone, email, cash_drawer_balance
    ) VALUES (
      v_company_id, 'Balance summary test', v_user_id, '01000000000',
      'balance-summary-company-' || v_user_id::TEXT || '@example.invalid', 3000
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
      v_wallet_id, v_company_id, 'Balance summary wallet', 'Other',
      '01000000000', 5000, 5000
    );

    PERFORM set_config('request.jwt.claim.sub', v_user_id::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_user_id::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );
    v_transaction_id := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_id, 'Debt customer', '01000000000',
      1000, 'not_received_cash', NULL, NULL, NULL, NULL
    );
    v_summary := public.get_financial_balance_summary();
    SELECT account.value INTO v_wallet
    FROM jsonb_array_elements(v_summary->'wallets') AS account(value)
    WHERE account.value->>'account_id' = v_wallet_id::TEXT;

    IF v_transaction_id IS NULL
       OR v_summary->>'suspended_drawer_debt_balance' IS NULL
       OR v_summary->>'available_drawer_balance' IS NULL
       OR (v_summary->>'gross_drawer_balance')::NUMERIC <> 3000
       OR (v_summary->>'suspended_drawer_debt_balance')::NUMERIC <> 1000
       OR (v_summary->>'available_drawer_balance')::NUMERIC <> 2000
       OR (v_summary->>'outstanding_debt_amount')::NUMERIC <> 1000
       OR (v_wallet->>'gross_balance')::NUMERIC <> 6000
       OR (v_wallet->>'suspended_debt_balance')::NUMERIC <> 0
       OR (v_wallet->>'available_balance')::NUMERIC <> 6000 THEN
      RAISE EXCEPTION 'Financial balance summary did not return drawer-based debt reserves';
    END IF;

    RAISE EXCEPTION 'ROLLBACK_BALANCE_SUMMARY_FIXTURE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_BALANCE_SUMMARY_FIXTURE' THEN
      RAISE;
    END IF;
  END;

  RAISE NOTICE 'PASS: balance summary exposes required drawer fields without wallet debt reserves';
END;
$test$;
