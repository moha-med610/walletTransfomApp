CREATE OR REPLACE FUNCTION public.open_financial_session(
  p_session_date DATE,
  p_opening_cash_drawer NUMERIC(14,2),
  p_account_openings JSONB,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_user_id UUID := auth.uid();
  v_session_id UUID;
  v_item JSONB;
  v_account_type public.ledger_account_type;
  v_account_id UUID;
  v_opening NUMERIC(14,2);
  v_current_balance NUMERIC(14,2);
  v_suspended_debt NUMERIC(14,2);
  v_cash_balance NUMERIC(14,2);
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('manage_sessions') THEN
    RAISE EXCEPTION 'Unauthorized to open financial session';
  END IF;
  IF p_session_date IS NULL OR p_opening_cash_drawer IS NULL
     OR ROUND(p_opening_cash_drawer, 2) < 0
     OR (p_account_openings IS NOT NULL AND jsonb_typeof(p_account_openings) <> 'array') THEN
    RAISE EXCEPTION 'Invalid financial session opening balances';
  END IF;

  SELECT cash_drawer_balance INTO v_cash_balance
  FROM public.companies
  WHERE id = v_company_id
  FOR UPDATE;
  IF v_cash_balance IS NULL THEN
    RAISE EXCEPTION 'Company not found';
  END IF;
  SELECT COALESCE(SUM(amount - settled_amount), 0) INTO v_suspended_debt
  FROM public.transactions
  WHERE company_id = v_company_id
    AND transaction_type = 'withdrawal'
    AND status = 'not_received_cash';
  IF ROUND(p_opening_cash_drawer, 2) - v_suspended_debt < 0 THEN
    RAISE EXCEPTION 'Opening cash drawer balance is below suspended debt';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.financial_sessions
    WHERE company_id = v_company_id AND status = 'open'
  ) THEN
    RAISE EXCEPTION 'An active financial session is already open';
  END IF;

  INSERT INTO public.financial_sessions (
    company_id, session_date, status, opening_cash_drawer, opened_by, notes
  ) VALUES (
    v_company_id, p_session_date, 'open', ROUND(p_opening_cash_drawer, 2), v_user_id, p_notes
  ) RETURNING id INTO v_session_id;

  UPDATE public.companies
  SET cash_drawer_balance = ROUND(p_opening_cash_drawer, 2), updated_at = now()
  WHERE id = v_company_id;

  IF ROUND(p_opening_cash_drawer, 2) <> v_cash_balance THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, entry_type, account_type, direction,
      amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, 'adjustment', 'cash_drawer',
      CASE WHEN p_opening_cash_drawer > v_cash_balance
        THEN 'debit'::public.ledger_direction
        ELSE 'credit'::public.ledger_direction
      END,
      ABS(ROUND(p_opening_cash_drawer, 2) - v_cash_balance),
      ROUND(p_opening_cash_drawer, 2), 'Opening cash balance reconciliation', v_user_id
    );
  END IF;
  INSERT INTO public.financial_ledger (
    company_id, session_id, entry_type, account_type, direction,
    amount, balance_after, description, created_by
  ) VALUES (
    v_company_id, v_session_id, 'opening_balance', 'cash_drawer',
    'debit'::public.ledger_direction,
    ROUND(p_opening_cash_drawer, 2), ROUND(p_opening_cash_drawer, 2),
    'Opening cash drawer balance', v_user_id
  );

  FOR v_item IN
    SELECT value FROM jsonb_array_elements(COALESCE(p_account_openings, '[]'::JSONB))
  LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
       OR v_item->>'account_type' IS NULL
       OR v_item->>'account_type' NOT IN ('wallet', 'instapay')
       OR v_item->>'account_id' IS NULL
       OR v_item->>'opening_balance' IS NULL THEN
      RAISE EXCEPTION 'Invalid account opening balance';
    END IF;
    v_account_type := (v_item->>'account_type')::public.ledger_account_type;
    v_account_id := (v_item->>'account_id')::UUID;
    v_opening := ROUND((v_item->>'opening_balance')::NUMERIC, 2);
    IF v_opening < 0 THEN
      RAISE EXCEPTION 'Account opening balance cannot be negative';
    END IF;

    IF v_account_type = 'wallet' THEN
      SELECT current_balance INTO v_current_balance
      FROM public.wallets
      WHERE id = v_account_id AND company_id = v_company_id
      FOR UPDATE;
    ELSE
      SELECT current_balance INTO v_current_balance
      FROM public.instapay_accounts
      WHERE id = v_account_id AND company_id = v_company_id
      FOR UPDATE;
    END IF;
    IF v_current_balance IS NULL THEN
      RAISE EXCEPTION 'Opening account does not belong to your company';
    END IF;
    IF v_account_type = 'wallet' THEN
      UPDATE public.wallets
      SET opening_balance = v_opening, current_balance = v_opening, updated_at = now()
      WHERE id = v_account_id;
    ELSE
      UPDATE public.instapay_accounts
      SET opening_balance = v_opening, current_balance = v_opening, updated_at = now()
      WHERE id = v_account_id;
    END IF;
    IF v_opening <> v_current_balance THEN
      INSERT INTO public.financial_ledger (
        company_id, session_id, entry_type, account_type, account_id,
        direction, amount, balance_after, description, created_by
      ) VALUES (
        v_company_id, v_session_id, 'adjustment', v_account_type, v_account_id,
        CASE WHEN v_opening > v_current_balance
          THEN 'debit'::public.ledger_direction
          ELSE 'credit'::public.ledger_direction
        END,
        ABS(v_opening - v_current_balance), v_opening,
        'Opening account balance reconciliation', v_user_id
      );
    END IF;

    INSERT INTO public.session_opening_balances (
      company_id, session_id, account_type, account_id, opening_balance
    ) VALUES (
      v_company_id, v_session_id, v_account_type, v_account_id, v_opening
    );
    INSERT INTO public.financial_ledger (
      company_id, session_id, entry_type, account_type, account_id,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, 'opening_balance', v_account_type, v_account_id,
      'debit'::public.ledger_direction, v_opening, v_opening,
      'Opening account balance snapshot', v_user_id
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_company_id, v_user_id, 'OPEN_SESSION', 'financial_session', v_session_id,
    jsonb_build_object(
      'session_date', p_session_date,
      'opening_cash', p_opening_cash_drawer,
      'account_count', jsonb_array_length(COALESCE(p_account_openings, '[]'::JSONB))
    )
  );
  RETURN v_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_financial_session(
  p_closing_cash_drawer NUMERIC(14,2),
  p_cash_adjustment_reason TEXT DEFAULT NULL,
  p_account_closings JSONB DEFAULT '[]'::JSONB,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_user_id UUID := auth.uid();
  v_session_id UUID;
  v_cash_balance NUMERIC(14,2);
  v_cash_delta NUMERIC(14,2);
  v_item JSONB;
  v_account_type public.ledger_account_type;
  v_account_id UUID;
  v_closing NUMERIC(14,2);
  v_account_balance NUMERIC(14,2);
  v_suspended_debt NUMERIC(14,2);
  v_account_delta NUMERIC(14,2);
  v_reason TEXT;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('manage_sessions') THEN
    RAISE EXCEPTION 'Unauthorized to close financial session';
  END IF;
  IF p_closing_cash_drawer IS NULL
     OR ROUND(p_closing_cash_drawer, 2) < 0
     OR jsonb_typeof(COALESCE(p_account_closings, '[]'::JSONB)) <> 'array' THEN
    RAISE EXCEPTION 'Invalid financial session closing balances';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(p_account_closings, '[]'::JSONB)) AS item(value)
    GROUP BY item.value->>'account_type', item.value->>'account_id'
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'An account can only be closed once per session';
  END IF;

  PERFORM 1 FROM public.companies WHERE id = v_company_id FOR UPDATE;
  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  FOR UPDATE;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'No active financial session to close';
  END IF;
  SELECT cash_drawer_balance INTO v_cash_balance
  FROM public.companies WHERE id = v_company_id;

  v_cash_delta := ROUND(p_closing_cash_drawer, 2) - v_cash_balance;
  SELECT COALESCE(SUM(amount - settled_amount), 0) INTO v_suspended_debt
  FROM public.transactions
  WHERE company_id = v_company_id
    AND transaction_type = 'withdrawal'
    AND status = 'not_received_cash';
  IF ROUND(p_closing_cash_drawer, 2) - v_suspended_debt < 0 THEN
    RAISE EXCEPTION 'Closing cash drawer balance cannot be below suspended debt';
  END IF;
  IF v_cash_delta <> 0
     AND (p_cash_adjustment_reason IS NULL OR length(trim(p_cash_adjustment_reason)) < 2) THEN
    RAISE EXCEPTION 'Cash reconciliation adjustment reason is required';
  END IF;
  IF v_cash_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, entry_type, account_type, direction,
      amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, 'adjustment', 'cash_drawer',
      CASE WHEN v_cash_delta > 0 THEN 'debit'::public.ledger_direction
           ELSE 'credit'::public.ledger_direction END,
      ABS(v_cash_delta), ROUND(p_closing_cash_drawer, 2),
      'Cash reconciliation: ' || p_cash_adjustment_reason, v_user_id
    );
  END IF;
  UPDATE public.companies
  SET cash_drawer_balance = ROUND(p_closing_cash_drawer, 2), updated_at = now()
  WHERE id = v_company_id;
  INSERT INTO public.financial_ledger (
    company_id, session_id, entry_type, account_type, direction,
    amount, balance_after, description, created_by
  ) VALUES (
    v_company_id, v_session_id, 'closing_balance', 'cash_drawer',
    'debit'::public.ledger_direction, ROUND(p_closing_cash_drawer, 2),
    ROUND(p_closing_cash_drawer, 2),
    'Closing cash drawer balance (carried forward)', v_user_id
  );

  FOR v_item IN
    SELECT value FROM jsonb_array_elements(COALESCE(p_account_closings, '[]'::JSONB))
  LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
       OR v_item->>'account_type' IS NULL
       OR v_item->>'account_type' NOT IN ('wallet', 'instapay')
       OR v_item->>'account_id' IS NULL
       OR v_item->>'closing_balance' IS NULL THEN
      RAISE EXCEPTION 'Invalid account closing balance';
    END IF;
    v_account_type := (v_item->>'account_type')::public.ledger_account_type;
    v_account_id := (v_item->>'account_id')::UUID;
    v_closing := ROUND((v_item->>'closing_balance')::NUMERIC, 2);
    v_reason := NULLIF(trim(COALESCE(v_item->>'adjustment_reason', '')), '');
    IF v_closing < 0 THEN
      RAISE EXCEPTION 'Account closing balance cannot be negative';
    END IF;

    IF v_account_type = 'wallet' THEN
      SELECT current_balance INTO v_account_balance
      FROM public.wallets
      WHERE id = v_account_id AND company_id = v_company_id
      FOR UPDATE;
    ELSE
      SELECT current_balance INTO v_account_balance
      FROM public.instapay_accounts
      WHERE id = v_account_id AND company_id = v_company_id
      FOR UPDATE;
    END IF;
    IF v_account_balance IS NULL THEN
      RAISE EXCEPTION 'Closing account does not belong to your company';
    END IF;
    v_account_delta := v_closing - v_account_balance;

    IF v_account_type = 'wallet' THEN
      UPDATE public.wallets
      SET current_balance = v_closing, updated_at = now()
      WHERE id = v_account_id;
    ELSE
      UPDATE public.instapay_accounts
      SET current_balance = v_closing, updated_at = now()
      WHERE id = v_account_id;
    END IF;
    IF v_account_delta <> 0 THEN
      INSERT INTO public.financial_ledger (
        company_id, session_id, entry_type, account_type, account_id,
        direction, amount, balance_after, description, created_by
      ) VALUES (
        v_company_id, v_session_id, 'adjustment', v_account_type, v_account_id,
        CASE WHEN v_account_delta > 0 THEN 'debit'::public.ledger_direction
             ELSE 'credit'::public.ledger_direction END,
        ABS(v_account_delta), v_closing,
        'Account reconciliation' || COALESCE(': ' || v_reason, ''),
        v_user_id
      );
    END IF;
    INSERT INTO public.financial_ledger (
      company_id, session_id, entry_type, account_type, account_id,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, 'closing_balance', v_account_type, v_account_id,
      'debit'::public.ledger_direction, v_closing, v_closing,
      'Closing account balance (carried forward)', v_user_id
    );

    UPDATE public.session_opening_balances
    SET closing_balance = v_closing,
        reconciliation_adjustment = v_account_delta,
        adjustment_reason = v_reason
    WHERE session_id = v_session_id
      AND account_id = v_account_id
      AND account_type = v_account_type;
    IF NOT FOUND THEN
      INSERT INTO public.session_opening_balances (
        company_id, session_id, account_type, account_id, opening_balance,
        closing_balance, reconciliation_adjustment, adjustment_reason
      ) VALUES (
        v_company_id, v_session_id, v_account_type, v_account_id,
        v_account_balance, v_closing, v_account_delta, v_reason
      );
    END IF;
  END LOOP;

  UPDATE public.financial_sessions
  SET status = 'closed',
      closing_cash_drawer = ROUND(p_closing_cash_drawer, 2),
      cash_reconciliation_adjustment = v_cash_delta,
      cash_adjustment_reason = p_cash_adjustment_reason,
      closed_by = v_user_id,
      closed_at = now(),
      notes = COALESCE(p_notes, notes)
  WHERE id = v_session_id;

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_company_id, v_user_id, 'CLOSE_SESSION', 'financial_session', v_session_id,
    jsonb_build_object(
      'closing_cash', p_closing_cash_drawer,
      'cash_diff', v_cash_delta,
      'account_closing_count', jsonb_array_length(COALESCE(p_account_closings, '[]'::JSONB))
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.open_financial_session(DATE, NUMERIC, JSONB, TEXT)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_financial_session(NUMERIC, TEXT, JSONB, TEXT)
  TO authenticated;
