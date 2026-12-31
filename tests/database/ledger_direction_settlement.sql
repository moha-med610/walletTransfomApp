-- Run against local Supabase. All fixture rows and the temporary trigger roll back.
DO $test$
DECLARE
  v_user_id UUID := gen_random_uuid();
  v_company_id UUID := gen_random_uuid();
  v_session_id UUID := gen_random_uuid();
  v_wallet_id UUID := gen_random_uuid();
  v_failed_tx_id UUID := gen_random_uuid();
  v_debt_tx_id UUID := gen_random_uuid();
  v_credit_tx_id UUID := gen_random_uuid();
  v_created_tx_id UUID;
  v_duplicate_tx_id UUID;
  v_role_id UUID;
  v_summary JSONB;
  v_debt_list JSONB;
  v_credit_list JSONB;
  v_failure_rejected BOOLEAN := FALSE;
  v_duplicate_rejected BOOLEAN;
  v_count INTEGER;
  v_balance NUMERIC(14,2);
  v_cash NUMERIC(14,2);
BEGIN
  BEGIN
    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      v_user_id, 'authenticated', 'authenticated',
      'ledger-cast-' || v_user_id::TEXT || '@example.invalid',
      '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
      '{"full_name":"Ledger cast test"}'::JSONB, now(), now()
    );

    SELECT id INTO v_role_id FROM public.roles WHERE code = 'owner';
    INSERT INTO public.companies (
      id, name, owner_id, phone, email, cash_drawer_balance
    ) VALUES (
      v_company_id, 'Ledger cast test', v_user_id, '01000000000',
      'ledger-cast-' || v_user_id::TEXT || '@example.invalid', 1000
    );
    INSERT INTO public.company_members (company_id, user_id, role_id)
    VALUES (v_company_id, v_user_id, v_role_id);
    INSERT INTO public.financial_sessions (
      id, company_id, session_date, opening_cash_drawer, opened_by
    ) VALUES (
      v_session_id, v_company_id, CURRENT_DATE, 1000, v_user_id
    );
    INSERT INTO public.wallets (
      id, company_id, name, provider, phone_number, opening_balance, current_balance
    ) VALUES (
      v_wallet_id, v_company_id, 'Ledger test wallet', 'Other',
      '01000000000', 500, 500
    );
    PERFORM set_config('request.jwt.claim.sub', v_user_id::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_user_id::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );
    PERFORM public.save_commission_rules(
      '{"belowThresholdAmount":1000,"belowThresholdFee":1,"stepAmount":1000,"stepFee":10}'::JSONB,
      '{"freeAboveAmount":500,"feeAtOrBelow":2}'::JSONB
    );
    v_failed_tx_id := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_id, 'Debt customer', '01000000000',
      20, 'not_received_cash', NULL, NULL, NULL, NULL
    );
    v_debt_tx_id := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_id, 'Debt customer', '01000000000',
      100, 'not_received_cash', NULL, NULL, NULL, NULL
    );
    v_credit_tx_id := public.create_transaction_atomic(
      'wallet', 'deposit', v_wallet_id, 'Credit customer', '01000000000',
      80, 'not_received_cash', NULL, NULL, NULL, NULL
    );

    v_summary := public.get_outstanding_summary();
    v_debt_list := public.get_outstanding_transactions(
      'debt', NULL, NULL, NULL, NULL, 'newest', 100, 0
    );
    v_credit_list := public.get_outstanding_transactions(
      'credit', NULL, NULL, NULL, NULL, 'newest', 100, 0
    );
    IF v_summary->'debt'->>'count' <> '2'
       OR (v_summary->'debt'->>'total_amount')::NUMERIC <> 120
       OR v_debt_list->>'count' <> '2'
       OR (v_debt_list->>'total_amount')::NUMERIC <> 120
       OR v_credit_list->>'count' <> '1'
       OR (v_credit_list->>'total_amount')::NUMERIC <> 80 THEN
      RAISE EXCEPTION
        'Outstanding pre-settlement totals did not match (summary %, debt %, credit %)',
        v_summary, v_debt_list, v_credit_list;
    END IF;

    EXECUTE $ddl$
      CREATE FUNCTION public.test_reject_ledger_insert()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      AS $fn$
      BEGIN
        RAISE EXCEPTION 'simulated ledger write failure';
      END;
      $fn$
    $ddl$;
    EXECUTE
      'CREATE TRIGGER test_reject_ledger_insert BEFORE INSERT ON public.financial_ledger '
      'FOR EACH ROW EXECUTE FUNCTION public.test_reject_ledger_insert()';

    BEGIN
      PERFORM public.settle_outstanding_transaction(v_failed_tx_id);
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'simulated ledger write failure' THEN
        v_failure_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;

    SELECT current_balance INTO v_balance
    FROM public.wallets WHERE id = v_wallet_id;
    SELECT cash_drawer_balance INTO v_cash
    FROM public.companies WHERE id = v_company_id;
    IF NOT v_failure_rejected
       OR (SELECT status FROM public.transactions WHERE id = v_failed_tx_id)
            <> 'not_received_cash'
       OR v_balance <> 540
       OR v_cash <> 1000
       OR (
         SELECT COUNT(*) FROM public.financial_ledger
         WHERE transaction_id = v_failed_tx_id
       ) <> 1
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_failed_tx_id AND account_type = 'wallet'
       ) THEN
      RAISE EXCEPTION 'Failed ledger write was not rolled back atomically';
    END IF;

    EXECUTE 'DROP TRIGGER test_reject_ledger_insert ON public.financial_ledger';
    EXECUTE 'DROP FUNCTION public.test_reject_ledger_insert()';

    PERFORM public.settle_outstanding_transaction(v_failed_tx_id);
    PERFORM public.settle_outstanding_transaction(v_debt_tx_id);
    PERFORM public.settle_outstanding_transaction(v_credit_tx_id);

    SELECT COUNT(*) INTO v_count
    FROM public.financial_ledger
    WHERE transaction_id = v_debt_tx_id;
    IF v_count <> 3
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_debt_tx_id
           AND account_type = 'wallet'
           AND direction = 'debit'::public.ledger_direction
           AND amount = 100
       )
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_debt_tx_id
           AND account_type = 'cash_drawer'
           AND direction = 'credit'::public.ledger_direction
           AND amount = 100
       )
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_debt_tx_id
           AND account_type = 'commission_revenue'
           AND direction = 'credit'::public.ledger_direction
           AND amount = 1
       ) THEN
      RAISE EXCEPTION 'Debt settlement ledger entries were incorrect';
    END IF;

    SELECT COUNT(*) INTO v_count
    FROM public.financial_ledger
    WHERE transaction_id = v_credit_tx_id;
    IF v_count <> 4
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_credit_tx_id
           AND account_type = 'wallet'
           AND direction = 'credit'::public.ledger_direction
           AND amount = 80
       )
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_credit_tx_id
           AND account_type = 'wallet'
           AND direction = 'debit'::public.ledger_direction
           AND amount = 80
       )
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_credit_tx_id
           AND account_type = 'cash_drawer'
           AND direction = 'debit'::public.ledger_direction
           AND amount = 80
       )
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_credit_tx_id
           AND account_type = 'commission_revenue'
           AND direction = 'credit'::public.ledger_direction
           AND amount = 2
       ) THEN
      RAISE EXCEPTION 'Credit collection ledger entries were incorrect';
    END IF;

    FOREACH v_duplicate_tx_id IN ARRAY ARRAY[v_failed_tx_id, v_debt_tx_id]
    LOOP
      v_duplicate_rejected := FALSE;
      BEGIN
        PERFORM public.settle_outstanding_transaction(v_duplicate_tx_id);
        RAISE EXCEPTION 'Duplicate settlement unexpectedly succeeded';
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM = 'Transaction is already settled' THEN
          v_duplicate_rejected := TRUE;
        ELSE
          RAISE;
        END IF;
      END;
      IF NOT v_duplicate_rejected THEN
        RAISE EXCEPTION 'Duplicate settlement was not rejected';
      END IF;
    END LOOP;

    v_duplicate_rejected := FALSE;
    BEGIN
      PERFORM public.settle_outstanding_transaction(v_credit_tx_id);
      RAISE EXCEPTION 'Duplicate credit collection unexpectedly succeeded';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Transaction is already settled' THEN
        v_duplicate_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_duplicate_rejected THEN
      RAISE EXCEPTION 'Duplicate credit collection was not rejected';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.transactions
      WHERE id IN (v_failed_tx_id, v_debt_tx_id, v_credit_tx_id)
        AND (status <> 'received_cash' OR received_at IS NULL
          OR received_session_id IS DISTINCT FROM v_session_id)
    ) OR EXISTS (
      SELECT 1 FROM public.transaction_status_history
      WHERE transaction_id IN (v_failed_tx_id, v_debt_tx_id, v_credit_tx_id)
        AND old_status = 'not_received_cash'
        AND (new_status <> 'received_cash' OR changed_by IS DISTINCT FROM v_user_id)
    ) OR EXISTS (
      SELECT 1 FROM public.audit_logs
      WHERE entity_id IN (v_failed_tx_id, v_debt_tx_id, v_credit_tx_id)
        AND actor_id IS DISTINCT FROM v_user_id
    ) OR EXISTS (
      SELECT 1 FROM public.transactions
      WHERE id IN (v_failed_tx_id, v_debt_tx_id, v_credit_tx_id)
        AND (settled_at IS NULL OR settled_by IS DISTINCT FROM v_user_id)
    ) THEN
      RAISE EXCEPTION 'Settlement status or audit history was incomplete';
    END IF;
    IF (
      SELECT COUNT(*) FROM public.transaction_status_history
      WHERE transaction_id IN (v_failed_tx_id, v_debt_tx_id, v_credit_tx_id)
        AND old_status = 'not_received_cash'
        AND new_status = 'received_cash'
    ) <> 3 OR (
      SELECT COUNT(*) FROM public.audit_logs
      WHERE entity_id IN (v_failed_tx_id, v_debt_tx_id, v_credit_tx_id)
        AND action IN ('SETTLE_DEBT', 'COLLECT_CREDIT')
    ) <> 3 THEN
      RAISE EXCEPTION 'Settlement audit records were missing or duplicated';
    END IF;

    v_summary := public.get_outstanding_summary();
    v_debt_list := public.get_outstanding_transactions(
      'debt', NULL, NULL, NULL, NULL, 'newest', 100, 0
    );
    v_credit_list := public.get_outstanding_transactions(
      'credit', NULL, NULL, NULL, NULL, 'newest', 100, 0
    );
    IF v_summary->'debt'->>'count' <> '0'
       OR v_summary->'credit'->>'count' <> '0'
       OR v_debt_list->>'count' <> '0'
       OR v_credit_list->>'count' <> '0' THEN
      RAISE EXCEPTION 'Settled transactions remained in outstanding totals';
    END IF;

    v_created_tx_id := public.create_transaction_atomic(
      p_service_type => 'wallet',
      p_transaction_type => 'withdrawal',
      p_account_id => v_wallet_id,
      p_customer_name => 'Ledger cast test',
      p_customer_phone => '01000000000',
      p_amount => 50,
      p_status => 'received_cash',
      p_override_commission => NULL,
      p_override_reason => NULL,
      p_notes => 'Ledger direction integration test',
      p_idempotency_key => 'ledger-direction-' || v_user_id::TEXT
    );

    SELECT COUNT(*) INTO v_count
    FROM public.financial_ledger
    WHERE transaction_id = v_created_tx_id;
    IF v_count <> 3
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_created_tx_id
           AND account_type = 'wallet'
           AND direction = 'debit'::public.ledger_direction
           AND amount = 50
       )
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_created_tx_id
           AND account_type = 'cash_drawer'
           AND direction = 'credit'::public.ledger_direction
           AND amount = 49
       )
       OR NOT EXISTS (
         SELECT 1 FROM public.financial_ledger
         WHERE transaction_id = v_created_tx_id
           AND account_type = 'commission_revenue'
           AND direction = 'credit'::public.ledger_direction
           AND amount = 1
       ) THEN
      RAISE EXCEPTION 'Transaction creation ledger entries were incorrect';
    END IF;

    SELECT current_balance INTO v_balance
    FROM public.wallets WHERE id = v_wallet_id;
    SELECT cash_drawer_balance INTO v_cash
    FROM public.companies WHERE id = v_company_id;
    IF v_balance <> 670 OR v_cash <> 911 THEN
      RAISE EXCEPTION 'Account or cash drawer balance was incorrect';
    END IF;

    RAISE EXCEPTION 'ROLLBACK_LEDGER_DIRECTION_FIXTURE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_LEDGER_DIRECTION_FIXTURE' THEN
      RAISE;
    END IF;
  END;

  RAISE NOTICE 'PASS: debt settlement, credit collection, creation, idempotency, audit, balances, and rollback';
END;
$test$;
