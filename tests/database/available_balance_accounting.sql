DO $test$
DECLARE
  v_user_id UUID := gen_random_uuid();
  v_company_id UUID := gen_random_uuid();
  v_session_id UUID := gen_random_uuid();
  v_credit_wallet_id UUID := gen_random_uuid();
  v_debt_wallet_id UUID := gen_random_uuid();
  v_credit_id UUID;
  v_debt_id UUID;
  v_probe_id UUID;
  v_settlement_id UUID;
  v_retry_id UUID;
  v_summary JSONB;
  v_report JSONB;
  v_outstanding_summary JSONB;
  v_outstanding_list JSONB;
  v_drawer_spend_rejected BOOLEAN := FALSE;
  v_duplicate_rejected BOOLEAN := FALSE;
  v_oversettlement_rejected BOOLEAN := FALSE;
  v_partial_edit_rejected BOOLEAN := FALSE;
  v_reconciliation_rejected BOOLEAN := FALSE;
  v_balance NUMERIC(14,2);
  v_cash NUMERIC(14,2);
  v_count INTEGER;
BEGIN
  BEGIN
    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      v_user_id, 'authenticated', 'authenticated',
      'available-balance-' || v_user_id::TEXT || '@example.invalid',
      '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
      '{"full_name":"Available balance test"}'::JSONB, now(), now()
    );
    INSERT INTO public.companies (
      id, name, owner_id, phone, email, cash_drawer_balance
    ) VALUES (
      v_company_id, 'Available balance test', v_user_id, '01000000000',
      'available-balance-company-' || v_user_id::TEXT || '@example.invalid', 3000
    );
    INSERT INTO public.company_members (company_id, user_id, role_id)
    SELECT v_company_id, v_user_id, id FROM public.roles WHERE code = 'owner';
    INSERT INTO public.financial_sessions (
      id, company_id, session_date, opening_cash_drawer, opened_by
    ) VALUES (v_session_id, v_company_id, CURRENT_DATE, 3000, v_user_id);
    INSERT INTO public.wallets (
      id, company_id, name, provider, phone_number, opening_balance, current_balance
    ) VALUES
      (v_credit_wallet_id, v_company_id, 'Credit wallet', 'Other', '01000000000', 5000, 5000),
      (v_debt_wallet_id, v_company_id, 'Debt wallet', 'Other', '01000000001', 5000, 5000);

    PERFORM set_config('request.jwt.claim.sub', v_user_id::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_user_id::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );

    v_credit_id := public.create_transaction_atomic(
      'wallet', 'deposit', v_credit_wallet_id, 'Credit customer', '01000000000',
      1000, 'not_received_cash', NULL, NULL, NULL, NULL
    );
    SELECT current_balance INTO v_balance
    FROM public.wallets WHERE id = v_credit_wallet_id;
    SELECT cash_drawer_balance INTO v_cash
    FROM public.companies WHERE id = v_company_id;
    IF v_balance <> 4000 OR v_cash <> 3000 THEN
      RAISE EXCEPTION 'Pending credit creation did not debit only the wallet';
    END IF;
    v_outstanding_summary := public.get_outstanding_summary();
    IF (v_outstanding_summary->'credit'->>'total_amount')::NUMERIC <> 1000
       OR (v_outstanding_summary->'credit'->>'count')::INTEGER <> 1 THEN
      RAISE EXCEPTION 'Outstanding credit summary did not report the pending credit';
    END IF;

    PERFORM public.settle_outstanding_transaction(v_credit_id);
    SELECT current_balance INTO v_balance
    FROM public.wallets WHERE id = v_credit_wallet_id;
    SELECT cash_drawer_balance INTO v_cash
    FROM public.companies WHERE id = v_company_id;
    IF v_balance <> 4000 OR v_cash <> 4000 THEN
      RAISE EXCEPTION 'Credit collection changed the wrong balances';
    END IF;

    UPDATE public.companies
    SET cash_drawer_balance = 3000
    WHERE id = v_company_id;
    INSERT INTO public.financial_ledger (
      company_id, session_id, entry_type, account_type, direction,
      amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, 'adjustment', 'cash_drawer',
      'credit'::public.ledger_direction, 1000, 3000,
      'Reset drawer between accounting scenarios', v_user_id
    );

    v_debt_id := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_debt_wallet_id, 'Debt customer', '01000000001',
      1000, 'not_received_cash', NULL, NULL, NULL, NULL
    );
    v_summary := public.get_financial_balance_summary();
    IF (
      SELECT (account.value->>'gross_balance')::NUMERIC
      FROM jsonb_array_elements(v_summary->'wallets') AS account(value)
      WHERE account.value->>'account_id' = v_debt_wallet_id::TEXT
    ) <> 6000 OR (
      SELECT (account.value->>'suspended_debt_balance')::NUMERIC
      FROM jsonb_array_elements(v_summary->'wallets') AS account(value)
      WHERE account.value->>'account_id' = v_debt_wallet_id::TEXT
    ) <> 0 OR (
      SELECT (account.value->>'available_balance')::NUMERIC
      FROM jsonb_array_elements(v_summary->'wallets') AS account(value)
      WHERE account.value->>'account_id' = v_debt_wallet_id::TEXT
    ) <> 6000 OR
       (v_summary->>'gross_drawer_balance')::NUMERIC <> 3000 OR
       (v_summary->>'suspended_drawer_debt_balance')::NUMERIC <> 1000 OR
       (v_summary->>'available_drawer_balance')::NUMERIC <> 2000 THEN
      RAISE EXCEPTION 'Debt must reserve the drawer, not the wallet';
    END IF;

    v_probe_id := public.create_transaction_atomic(
      'wallet', 'deposit', v_debt_wallet_id, 'No wallet reserve probe', '01000000001',
      500, 'not_received_cash', NULL, NULL, NULL, NULL
    );
    PERFORM public.cancel_transaction_atomic(v_probe_id, 'Verify wallet is not reserved');
    SELECT current_balance INTO v_balance
    FROM public.wallets WHERE id = v_debt_wallet_id;
    IF v_balance <> 6000 THEN
      RAISE EXCEPTION 'Drawer debt reservation incorrectly reduced available wallet balance';
    END IF;

    BEGIN
      PERFORM public.create_transaction_atomic(
        'wallet', 'withdrawal', v_debt_wallet_id, 'Drawer overspend attempt', '01000000001',
        2500, 'received_cash', NULL, NULL, NULL, NULL
      );
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Insufficient available cash drawer balance' THEN
        v_drawer_spend_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_drawer_spend_rejected OR EXISTS (
      SELECT 1 FROM public.transactions
      WHERE company_id = v_company_id AND customer_name = 'Drawer overspend attempt'
    ) THEN
      RAISE EXCEPTION 'A transaction spent drawer funds reserved for debt';
    END IF;
    BEGIN
      PERFORM public.close_financial_session(
        500, 'Below outstanding debt',
        jsonb_build_array(jsonb_build_object(
          'account_type', 'wallet',
          'account_id', v_debt_wallet_id,
          'closing_balance', 6000
        )),
        NULL
      );
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Closing cash drawer balance cannot be below suspended debt' THEN
        v_reconciliation_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_reconciliation_rejected THEN
      RAISE EXCEPTION 'Session close allowed reconciliation below suspended debt';
    END IF;

    v_settlement_id := public.settle_outstanding_transaction(
      v_debt_id, 400, 'partial-debt-settle-1'
    );
    v_retry_id := public.settle_outstanding_transaction(
      v_debt_id, 400, 'partial-debt-settle-1'
    );
    IF v_retry_id <> v_settlement_id THEN
      RAISE EXCEPTION 'Retry with the same settlement key was not idempotent';
    END IF;
    v_summary := public.get_financial_balance_summary();
    SELECT cash_drawer_balance INTO v_cash
    FROM public.companies WHERE id = v_company_id;
    IF v_cash <> 3000
       OR (v_summary->>'suspended_drawer_debt_balance')::NUMERIC <> 600
       OR (v_summary->>'available_drawer_balance')::NUMERIC <> 2400
       OR (SELECT settled_amount FROM public.transactions WHERE id = v_debt_id) <> 400
       OR (SELECT status FROM public.transactions WHERE id = v_debt_id) <> 'not_received_cash'
       OR (SELECT COUNT(*) FROM public.transaction_settlements WHERE transaction_id = v_debt_id) <> 1 THEN
      RAISE EXCEPTION 'Partial debt settlement did not release only its settled drawer reservation';
    END IF;
    v_outstanding_summary := public.get_outstanding_summary();
    v_outstanding_list := public.get_outstanding_transactions(
      'debt', NULL, NULL, NULL, NULL, 'newest', 20, 0
    );
    IF (v_outstanding_summary->'debt'->>'total_amount')::NUMERIC <> 600
       OR (v_outstanding_summary->'debt'->>'count')::INTEGER <> 1
       OR (v_outstanding_list->>'total_amount')::NUMERIC <> 600
       OR (v_outstanding_list->>'count')::INTEGER <> 1
       OR (v_outstanding_list->'items'->0->>'remaining_amount')::NUMERIC <> 600 THEN
      RAISE EXCEPTION 'Outstanding list and summary did not report the partial debt remainder';
    END IF;

    BEGIN
      PERFORM public.edit_pending_transaction(
        v_debt_id, v_debt_wallet_id, 'Debt customer', '01000000001',
        300, NULL, 'Reject amount below prior settlement'
      );
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Edited amount cannot be less than the amount already settled' THEN
        v_partial_edit_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_partial_edit_rejected THEN
      RAISE EXCEPTION 'Pending debt was edited below its amount already settled';
    END IF;

    BEGIN
      PERFORM public.settle_outstanding_transaction(
        v_debt_id, 601, 'excess-debt-settlement'
      );
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM LIKE 'Settlement amount must be positive%' THEN
        v_oversettlement_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_oversettlement_rejected THEN
      RAISE EXCEPTION 'Debt settlement exceeded its outstanding amount';
    END IF;

    PERFORM public.settle_outstanding_transaction(
      v_debt_id, 600, 'partial-debt-settle-2'
    );
    SELECT current_balance INTO v_balance
    FROM public.wallets WHERE id = v_debt_wallet_id;
    SELECT cash_drawer_balance INTO v_cash
    FROM public.companies WHERE id = v_company_id;
    v_summary := public.get_financial_balance_summary();
    IF v_balance <> 6000 OR v_cash <> 3000
       OR (v_summary->>'suspended_drawer_debt_balance')::NUMERIC <> 0
       OR (v_summary->>'available_drawer_balance')::NUMERIC <> 3000
       OR (SELECT settled_at FROM public.transactions WHERE id = v_debt_id) IS NULL
       OR (SELECT settled_by FROM public.transactions WHERE id = v_debt_id) <> v_user_id THEN
      RAISE EXCEPTION 'Debt settlement did not release the reservation and debit cash exactly once';
    END IF;
    v_outstanding_summary := public.get_outstanding_summary();
    v_outstanding_list := public.get_outstanding_transactions(
      'debt', NULL, NULL, NULL, NULL, 'newest', 20, 0
    );
    IF (v_outstanding_summary->'debt'->>'total_amount')::NUMERIC <> 0
       OR (v_outstanding_summary->'debt'->>'count')::INTEGER <> 0
       OR (v_outstanding_list->>'total_amount')::NUMERIC <> 0
       OR (v_outstanding_list->>'count')::INTEGER <> 0
       OR jsonb_array_length(v_outstanding_list->'items') <> 0 THEN
      RAISE EXCEPTION 'Settled debt remained in outstanding data';
    END IF;

    SELECT COUNT(*) INTO v_count
    FROM public.financial_ledger
    WHERE transaction_id = v_debt_id AND account_type = 'cash_drawer';
    IF v_count <> 0 THEN
      RAISE EXCEPTION 'Debt settlement created a drawer movement or duplicate reservation ledger';
    END IF;

    BEGIN
      PERFORM public.settle_outstanding_transaction(v_debt_id);
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Transaction is already settled' THEN
        v_duplicate_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;
    IF NOT v_duplicate_rejected THEN
      RAISE EXCEPTION 'Duplicate debt settlement was not rejected';
    END IF;

    v_report := public.get_financial_report_summary(v_session_id, NULL, FALSE);
    IF (v_report->>'total_debt')::NUMERIC <> 0
       OR (v_report->>'total_credit')::NUMERIC <> 0
       OR (v_report->>'cash_in')::NUMERIC <> 1000
       OR (v_report->>'cash_out')::NUMERIC <> 0 THEN
      RAISE EXCEPTION 'Ledger-backed report summary is inconsistent';
    END IF;
    IF (SELECT status FROM public.transactions WHERE id = v_credit_id) <> 'received_cash'
       OR EXISTS (
         SELECT 1 FROM public.transactions
         WHERE id IN (v_credit_id, v_debt_id) AND settled_by IS DISTINCT FROM v_user_id
       ) THEN
      RAISE EXCEPTION 'Settlement history is incomplete';
    END IF;

    RAISE EXCEPTION 'ROLLBACK_AVAILABLE_BALANCE_FIXTURE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_AVAILABLE_BALANCE_FIXTURE' THEN
      RAISE;
    END IF;
  END;

  RAISE NOTICE 'PASS: credit/debt balance rules, suspended-balance enforcement, settlement, and reports';
END;
$test$;
