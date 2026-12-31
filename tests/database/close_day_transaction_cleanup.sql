DO $test$
DECLARE
  v_user_id UUID := gen_random_uuid();
  v_company_id UUID := gen_random_uuid();
  v_wallet_id UUID := gen_random_uuid();
  v_session_id UUID;
  v_pending_debt_id UUID;
  v_pending_credit_id UUID;
  v_completed_withdrawal_id UUID;
  v_completed_deposit_id UUID;
  v_before_summary JSONB;
  v_after_summary JSONB;
  v_before_all_summary JSONB;
  v_after_all_summary JSONB;
  v_cash_before NUMERIC(14,2);
  v_wallet_before NUMERIC(14,2);
  v_rejected BOOLEAN := FALSE;
BEGIN
  BEGIN
    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      v_user_id, 'authenticated', 'authenticated',
      'day-close-' || v_user_id::TEXT || '@example.invalid',
      '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
      '{"full_name":"Day close test"}'::JSONB, now(), now()
    );
    INSERT INTO public.companies (id, name, owner_id, phone, email)
    VALUES (
      v_company_id, 'Day close test', v_user_id, '01000000000',
      'day-close-company-' || v_user_id::TEXT || '@example.invalid'
    );
    INSERT INTO public.company_members (company_id, user_id, role_id)
    SELECT v_company_id, v_user_id, id FROM public.roles WHERE code = 'owner';
    INSERT INTO public.wallets (
      id, company_id, name, provider, phone_number, opening_balance, current_balance
    ) VALUES (
      v_wallet_id, v_company_id, 'Day close wallet', 'Other',
      '01000000000', 1000, 1000
    );

    PERFORM set_config('request.jwt.claim.sub', v_user_id::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_user_id::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );

    v_session_id := public.open_financial_session(
      CURRENT_DATE,
      5000,
      jsonb_build_array(jsonb_build_object(
        'account_type', 'wallet',
        'account_id', v_wallet_id,
        'opening_balance', 1000
      )),
      'Day close cleanup test'
    );

    BEGIN
      PERFORM public.create_transaction_atomic(
        'wallet', 'deposit', v_wallet_id, '   ', NULL, 10,
        'not_received_cash', NULL, NULL, NULL, NULL
      );
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM = 'اسم العميل مطلوب في حالة عدم استلام العملية' THEN
        v_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_rejected THEN
      RAISE EXCEPTION 'Database accepted a blank customer name for an unreceived transaction';
    END IF;

    v_pending_debt_id := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_id, 'Debt customer', NULL, 100,
      'not_received_cash', NULL, NULL, NULL, 'pending-debt-' || v_session_id::TEXT
    );
    v_pending_credit_id := public.create_transaction_atomic(
      'wallet', 'deposit', v_wallet_id, 'Credit customer', NULL, 80,
      'not_received_cash', NULL, NULL, NULL, 'pending-credit-' || v_session_id::TEXT
    );
    v_completed_withdrawal_id := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_id, 'Withdrawal customer', NULL, 30,
      'received_cash', NULL, NULL, NULL, 'completed-withdrawal-' || v_session_id::TEXT
    );
    v_completed_deposit_id := public.create_transaction_atomic(
      'wallet', 'deposit', v_wallet_id, 'Deposit customer', NULL, 40,
      'received_cash', NULL, NULL, NULL, 'completed-deposit-' || v_session_id::TEXT
    );

    v_before_summary := public.get_financial_report_summary(v_session_id, NULL, FALSE);
    v_before_all_summary := public.get_financial_report_summary(NULL, NULL, TRUE);
    SELECT cash_drawer_balance INTO v_cash_before
    FROM public.companies WHERE id = v_company_id;
    SELECT current_balance INTO v_wallet_before
    FROM public.wallets WHERE id = v_wallet_id;

    BEGIN
      PERFORM public.close_financial_session_and_cleanup(
        v_session_id, v_cash_before + 1, NULL, '[]'::JSONB, NULL
      );
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Cash reconciliation adjustment reason is required' THEN
        v_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_rejected
       OR (SELECT status FROM public.financial_sessions WHERE id = v_session_id) <> 'open'
       OR NOT EXISTS (
         SELECT 1 FROM public.transactions
         WHERE id IN (v_completed_withdrawal_id, v_completed_deposit_id)
       ) THEN
      RAISE EXCEPTION 'Failed close partially changed the session or deleted transactions';
    END IF;

    v_rejected := FALSE;
    PERFORM public.close_financial_session_and_cleanup(
      v_session_id,
      v_cash_before,
      NULL,
      jsonb_build_array(jsonb_build_object(
        'account_type', 'wallet',
        'account_id', v_wallet_id,
        'closing_balance', v_wallet_before
      )),
      NULL
    );

    v_after_summary := public.get_financial_report_summary(v_session_id, NULL, FALSE);
    v_after_all_summary := public.get_financial_report_summary(NULL, NULL, TRUE);
    IF v_after_summary <> v_before_summary OR v_after_all_summary <> v_before_all_summary THEN
      RAISE EXCEPTION 'Close-day cleanup changed the saved financial report summary';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.transactions
      WHERE id IN (v_completed_withdrawal_id, v_completed_deposit_id)
    ) THEN
      RAISE EXCEPTION 'Completed transactions were not removed';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.transactions WHERE id = v_pending_debt_id)
       OR NOT EXISTS (SELECT 1 FROM public.transactions WHERE id = v_pending_credit_id) THEN
      RAISE EXCEPTION 'Unreceived debt or credit was removed';
    END IF;
    IF (
      SELECT COUNT(DISTINCT transaction_id)
      FROM public.financial_ledger
      WHERE transaction_id IN (v_completed_withdrawal_id, v_completed_deposit_id)
    ) <> 2 THEN
      RAISE EXCEPTION 'Historical ledger links were lost';
    END IF;
    IF (SELECT cash_drawer_balance FROM public.companies WHERE id = v_company_id) <> v_cash_before
       OR (SELECT current_balance FROM public.wallets WHERE id = v_wallet_id) <> v_wallet_before THEN
      RAISE EXCEPTION 'Transaction deletion changed the drawer or wallet balance';
    END IF;

    v_rejected := FALSE;
    BEGIN
      PERFORM public.close_financial_session_and_cleanup(
        v_session_id, v_cash_before, NULL, '[]'::JSONB, NULL
      );
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM LIKE 'Financial session is not open%' THEN
        v_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_rejected THEN
      RAISE EXCEPTION 'A closed financial day was closed more than once';
    END IF;

    RAISE EXCEPTION 'ROLLBACK_DAY_CLOSE_CLEANUP_FIXTURE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_DAY_CLOSE_CLEANUP_FIXTURE' THEN
      RAISE;
    END IF;
  END;

  RAISE NOTICE 'PASS: no-report close-day cleanup preserves summaries, balances, pending records, and customer-name validation';
END;
$test$;
