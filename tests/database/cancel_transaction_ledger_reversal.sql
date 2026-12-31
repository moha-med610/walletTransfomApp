DO $test$
DECLARE
  v_user_id UUID := gen_random_uuid();
  v_company_id UUID := gen_random_uuid();
  v_session_id UUID := gen_random_uuid();
  v_wallet_id UUID := gen_random_uuid();
  v_debt_id UUID;
  v_deposit_id UUID;
  v_balance NUMERIC(14,2);
  v_cash NUMERIC(14,2);
  v_summary JSONB;
BEGIN
  BEGIN
    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      v_user_id, 'authenticated', 'authenticated',
      'ledger-reversal-' || v_user_id::TEXT || '@example.invalid',
      '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
      '{"full_name":"Ledger reversal test"}'::JSONB, now(), now()
    );
    INSERT INTO public.companies (
      id, name, owner_id, phone, email, cash_drawer_balance
    ) VALUES (
      v_company_id, 'Ledger reversal test', v_user_id, '01000000000',
      'ledger-reversal-company-' || v_user_id::TEXT || '@example.invalid', 3000
    );
    INSERT INTO public.company_members (company_id, user_id, role_id)
    SELECT v_company_id, v_user_id, id FROM public.roles WHERE code = 'owner';
    INSERT INTO public.financial_sessions (
      id, company_id, session_date, opening_cash_drawer, opened_by
    ) VALUES (v_session_id, v_company_id, CURRENT_DATE, 3000, v_user_id);
    INSERT INTO public.wallets (
      id, company_id, name, provider, phone_number, opening_balance, current_balance
    ) VALUES (
      v_wallet_id, v_company_id, 'Reversal wallet', 'Other',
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
    PERFORM public.cancel_transaction_atomic(v_debt_id, 'Customer cancelled');
    SELECT current_balance INTO v_balance FROM public.wallets WHERE id = v_wallet_id;
    SELECT cash_drawer_balance INTO v_cash FROM public.companies WHERE id = v_company_id;
    v_summary := public.get_financial_balance_summary();
    IF v_balance <> 5000 OR v_cash <> 3000
       OR (v_summary->>'outstanding_debt_amount')::NUMERIC <> 0
       OR (SELECT status FROM public.transactions WHERE id = v_debt_id) <> 'cancelled'
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_debt_id AND entry_type = 'reversal'
           AND account_type = 'wallet'
           AND direction = 'credit'::public.ledger_direction
           AND amount = 1000
       ) THEN
      RAISE EXCEPTION 'Pending debt cancellation did not reverse its actual account movement';
    END IF;

    v_deposit_id := public.create_transaction_atomic(
      'wallet', 'deposit', v_wallet_id, 'Deposit customer', '01000000000',
      500, 'received_cash', NULL, NULL, NULL, NULL
    );
    PERFORM public.cancel_transaction_atomic(v_deposit_id, 'Incorrect deposit');
    SELECT current_balance INTO v_balance FROM public.wallets WHERE id = v_wallet_id;
    SELECT cash_drawer_balance INTO v_cash FROM public.companies WHERE id = v_company_id;
    IF v_balance <> 5000 OR v_cash <> 3000
       OR (
         SELECT SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END)
         FROM public.financial_ledger
         WHERE transaction_id = v_deposit_id AND account_type = 'commission_revenue'
       ) <> 0 THEN
      RAISE EXCEPTION 'Completed deposit cancellation did not reverse ledger movements';
    END IF;

    RAISE EXCEPTION 'ROLLBACK_LEDGER_REVERSAL_FIXTURE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_LEDGER_REVERSAL_FIXTURE' THEN
      RAISE;
    END IF;
  END;

  RAISE NOTICE 'PASS: cancellation reverses recorded movements without changing pending drawer cash';
END;
$test$;
