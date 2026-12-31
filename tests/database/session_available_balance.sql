DO $test$
DECLARE
  v_user_id UUID := gen_random_uuid();
  v_company_id UUID := gen_random_uuid();
  v_wallet_id UUID := gen_random_uuid();
  v_first_session UUID;
  v_second_session UUID;
  v_debt_id UUID;
  v_close_rejected BOOLEAN := FALSE;
  v_open_rejected BOOLEAN := FALSE;
  v_wallet_balance NUMERIC(14,2);
  v_cash_balance NUMERIC(14,2);
BEGIN
  BEGIN
    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      v_user_id, 'authenticated', 'authenticated',
      'session-reserve-' || v_user_id::TEXT || '@example.invalid',
      '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
      '{"full_name":"Session reserve test"}'::JSONB, now(), now()
    );
    INSERT INTO public.companies (id, name, owner_id, phone, email)
    VALUES (
      v_company_id, 'Session reserve test', v_user_id, '01000000000',
      'session-reserve-company-' || v_user_id::TEXT || '@example.invalid'
    );
    INSERT INTO public.company_members (company_id, user_id, role_id)
    SELECT v_company_id, v_user_id, id FROM public.roles WHERE code = 'owner';
    INSERT INTO public.wallets (
      id, company_id, name, provider, phone_number, opening_balance, current_balance
    ) VALUES (
      v_wallet_id, v_company_id, 'Session reserve wallet', 'Other',
      '01000000000', 0, 0
    );

    PERFORM set_config('request.jwt.claim.sub', v_user_id::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_user_id::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );

    v_first_session := public.open_financial_session(
      CURRENT_DATE, 3000,
      jsonb_build_array(jsonb_build_object(
        'account_type', 'wallet',
        'account_id', v_wallet_id,
        'opening_balance', 5000
      )),
      'Open for reserve test'
    );
    v_debt_id := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_id, 'Debt customer', '01000000000',
      1000, 'not_received_cash', NULL, NULL, NULL, NULL
    );

    BEGIN
      PERFORM public.close_financial_session(
        500, NULL,
        jsonb_build_array(jsonb_build_object(
          'account_type', 'wallet',
          'account_id', v_wallet_id,
          'closing_balance', 500
        )),
        NULL
      );
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Closing cash drawer balance cannot be below suspended debt' THEN
        v_close_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_close_rejected
       OR (SELECT status FROM public.financial_sessions WHERE id = v_first_session) <> 'open' THEN
      RAISE EXCEPTION 'Session close allowed a closing drawer balance below reserved debt';
    END IF;

    PERFORM public.close_financial_session(
      3000, NULL,
      jsonb_build_array(jsonb_build_object(
        'account_type', 'wallet',
        'account_id', v_wallet_id,
        'closing_balance', 6000
      )),
      NULL
    );

    BEGIN
      PERFORM public.open_financial_session(
        CURRENT_DATE, 500,
        jsonb_build_array(jsonb_build_object(
          'account_type', 'wallet',
          'account_id', v_wallet_id,
          'opening_balance', 6000
        )),
        NULL
      );
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Opening cash drawer balance is below suspended debt' THEN
        v_open_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_open_rejected THEN
      RAISE EXCEPTION 'Session opening allowed an opening balance below reserved debt';
    END IF;

    v_second_session := public.open_financial_session(
      CURRENT_DATE, 3000,
      jsonb_build_array(jsonb_build_object(
        'account_type', 'wallet',
        'account_id', v_wallet_id,
        'opening_balance', 6000
      )),
      NULL
    );
    PERFORM public.settle_outstanding_transaction(v_debt_id);

    SELECT current_balance INTO v_wallet_balance
    FROM public.wallets WHERE id = v_wallet_id;
    SELECT cash_drawer_balance INTO v_cash_balance
    FROM public.companies WHERE id = v_company_id;
    IF v_wallet_balance <> 6000 OR v_cash_balance <> 2000
       OR (SELECT status FROM public.financial_sessions WHERE id = v_first_session) <> 'closed'
       OR (SELECT status FROM public.financial_sessions WHERE id = v_second_session) <> 'open' THEN
      RAISE EXCEPTION 'Session reconciliation changed reserved or actual balances incorrectly';
    END IF;

    RAISE EXCEPTION 'ROLLBACK_SESSION_RESERVE_FIXTURE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_SESSION_RESERVE_FIXTURE' THEN
      RAISE;
    END IF;
  END;

  RAISE NOTICE 'PASS: session opening/closing preserve outstanding debt reservations';
END;
$test$;
