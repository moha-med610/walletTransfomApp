-- Correct debt and credit settlement separately and restore the RPC signature
-- used by the mobile application.

CREATE OR REPLACE FUNCTION public.settle_outstanding_transaction(
  p_transaction_id UUID,
  p_amount NUMERIC,
  p_idempotency_key TEXT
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
  v_transaction public.transactions%ROWTYPE;
  v_previous public.transaction_settlements%ROWTYPE;
  v_settlement_id UUID;
  v_settled_at TIMESTAMPTZ := clock_timestamp();
  v_amount NUMERIC(14,2);
  v_remaining NUMERIC(14,2);
  v_cash_balance NUMERIC(14,2);
  v_new_settled_amount NUMERIC(14,2);
  v_new_status public.transaction_status;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('edit_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to settle or collect transactions';
  END IF;
  IF p_idempotency_key IS NULL
     OR length(trim(p_idempotency_key)) < 8
     OR length(p_idempotency_key) > 128 THEN
    RAISE EXCEPTION 'A valid settlement idempotency key is required';
  END IF;

  PERFORM 1
  FROM public.companies
  WHERE id = v_company_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Company not found';
  END IF;

  SELECT * INTO v_previous
  FROM public.transaction_settlements
  WHERE company_id = v_company_id
    AND idempotency_key = p_idempotency_key;
  IF v_previous.id IS NOT NULL THEN
    IF v_previous.transaction_id <> p_transaction_id
       OR (p_amount IS NOT NULL AND v_previous.amount <> ROUND(p_amount, 2)) THEN
      RAISE EXCEPTION 'Settlement idempotency key was reused with different values';
    END IF;
    RETURN v_previous.id;
  END IF;

  SELECT * INTO v_transaction
  FROM public.transactions
  WHERE id = p_transaction_id
    AND company_id = v_company_id
  FOR UPDATE;
  IF v_transaction.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;
  IF v_transaction.transaction_type NOT IN ('withdrawal', 'deposit') THEN
    RAISE EXCEPTION 'Transfer transactions are no longer supported';
  END IF;
  IF v_transaction.status <> 'not_received_cash' THEN
    RAISE EXCEPTION 'Transaction is already settled';
  END IF;

  v_remaining := v_transaction.amount - v_transaction.settled_amount;
  IF v_remaining <= 0 THEN
    RAISE EXCEPTION 'Transaction is already settled';
  END IF;
  v_amount := COALESCE(ROUND(p_amount, 2), v_remaining);
  IF v_amount <= 0 OR v_amount > v_remaining THEN
    RAISE EXCEPTION 'Settlement amount must be positive and no greater than the outstanding amount';
  END IF;

  v_new_settled_amount := v_transaction.settled_amount + v_amount;
  v_new_status := CASE
    WHEN v_new_settled_amount = v_transaction.amount
      THEN 'received_cash'::public.transaction_status
    ELSE 'not_received_cash'::public.transaction_status
  END;

  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id
    AND status = 'open'
  FOR UPDATE;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Please open a new financial day before settlement';
  END IF;

  SELECT cash_drawer_balance INTO v_cash_balance
  FROM public.companies
  WHERE id = v_company_id;

  IF v_transaction.transaction_type = 'deposit' THEN
    -- Credit settlement: collect cash into the drawer. The wallet is unchanged.
    UPDATE public.companies
    SET cash_drawer_balance = v_cash_balance + v_amount,
        updated_at = v_settled_at
    WHERE id = v_company_id;

    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, p_transaction_id,
      'deposit', 'cash_drawer',
      'debit'::public.ledger_direction,
      v_amount, v_cash_balance + v_amount,
      'Credit collection cash received', v_user_id
    );
  END IF;
  -- Debt settlement: release only the outstanding reservation. It does not
  -- change the actual cash drawer total or any wallet balance.

  INSERT INTO public.transaction_settlements (
    company_id, transaction_id, session_id, amount, idempotency_key,
    settled_by, settled_at
  ) VALUES (
    v_company_id, p_transaction_id, v_session_id, v_amount,
    p_idempotency_key, v_user_id, v_settled_at
  ) RETURNING id INTO v_settlement_id;

  UPDATE public.transactions
  SET settled_amount = v_new_settled_amount,
      status = v_new_status,
      received_at = CASE
        WHEN v_new_status = 'received_cash' THEN v_settled_at
        ELSE received_at
      END,
      received_session_id = CASE
        WHEN v_new_status = 'received_cash' THEN v_session_id
        ELSE received_session_id
      END,
      settled_at = v_settled_at,
      settled_by = v_user_id,
      updated_at = v_settled_at
  WHERE id = p_transaction_id;

  IF v_new_status = 'received_cash' THEN
    INSERT INTO public.transaction_status_history (
      company_id, transaction_id, old_status, new_status, changed_by,
      reason, changed_at
    ) VALUES (
      v_company_id, p_transaction_id, 'not_received_cash', 'received_cash',
      v_user_id,
      CASE
        WHEN v_transaction.transaction_type = 'withdrawal' THEN 'Debt fully settled'
        ELSE 'Credit fully collected'
      END,
      v_settled_at
    );
  END IF;

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_company_id, v_user_id,
    CASE
      WHEN v_transaction.transaction_type = 'withdrawal' THEN 'SETTLE_DEBT'
      ELSE 'COLLECT_CREDIT'
    END,
    'transaction', p_transaction_id,
    jsonb_build_object(
      'settlement_id', v_settlement_id,
      'settlement_amount', v_amount,
      'settled_total', v_new_settled_amount,
      'remaining_amount', v_transaction.amount - v_new_settled_amount,
      'drawer_movement', CASE
        WHEN v_transaction.transaction_type = 'deposit' THEN v_amount
        ELSE 0
      END
    )
  );

  RETURN v_settlement_id;
END;
$$;

-- Existing database callers can use the legacy one-argument form.
DROP FUNCTION IF EXISTS public.settle_outstanding_transaction(UUID);

CREATE OR REPLACE FUNCTION public.settle_outstanding_transaction(p_transaction_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN public.settle_outstanding_transaction(
    p_transaction_id,
    NULL,
    'legacy-settlement-' || gen_random_uuid()::TEXT
  );
END;
$$;

-- Compatibility name for older clients that used the reported RPC name.
CREATE OR REPLACE FUNCTION public.still_outgoing_outstanding_transaction(
  p_transaction_id UUID,
  p_amount NUMERIC DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_key TEXT;
BEGIN
  v_key := COALESCE(
    NULLIF(trim(p_idempotency_key), ''),
    'legacy-still-outgoing-' || gen_random_uuid()::TEXT
  );
  RETURN public.settle_outstanding_transaction(p_transaction_id, p_amount, v_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_financial_balance_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_result JSONB;
BEGIN
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized to view financial balances';
  END IF;

  SELECT jsonb_build_object(
    'cash_drawer_balance', company.cash_drawer_balance,
    'gross_drawer_balance', company.cash_drawer_balance,
    'suspended_drawer_debt_balance', COALESCE(outstanding_debt.amount, 0),
    'available_drawer_balance',
      GREATEST(0, company.cash_drawer_balance - COALESCE(outstanding_debt.amount, 0)),
    'cash_drawer_ledger_balance', (
      SELECT ledger.balance_after
      FROM public.financial_ledger AS ledger
      WHERE ledger.company_id = company.id
        AND ledger.account_type = 'cash_drawer'
        AND ledger.balance_after IS NOT NULL
      ORDER BY ledger.created_at DESC, ledger.id DESC
      LIMIT 1
    ),
    'wallets', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'account_id', wallet.id,
        'gross_balance', wallet.current_balance,
        'suspended_debt_balance', 0,
        'available_balance', wallet.current_balance,
        'ledger_balance', latest.balance_after
      ) ORDER BY wallet.name, wallet.id)
      FROM public.wallets AS wallet
      LEFT JOIN LATERAL (
        SELECT ledger.balance_after
        FROM public.financial_ledger AS ledger
        WHERE ledger.company_id = wallet.company_id
          AND ledger.account_type = 'wallet'
          AND ledger.account_id = wallet.id
          AND ledger.balance_after IS NOT NULL
        ORDER BY ledger.created_at DESC, ledger.id DESC
        LIMIT 1
      ) AS latest ON TRUE
      WHERE wallet.company_id = company.id
    ), '[]'::JSONB),
    'instapay_accounts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'account_id', account.id,
        'gross_balance', account.current_balance,
        'suspended_debt_balance', 0,
        'available_balance', account.current_balance,
        'ledger_balance', latest.balance_after
      ) ORDER BY account.name, account.id)
      FROM public.instapay_accounts AS account
      LEFT JOIN LATERAL (
        SELECT ledger.balance_after
        FROM public.financial_ledger AS ledger
        WHERE ledger.company_id = account.company_id
          AND ledger.account_type = 'instapay'
          AND ledger.account_id = account.id
          AND ledger.balance_after IS NOT NULL
        ORDER BY ledger.created_at DESC, ledger.id DESC
        LIMIT 1
      ) AS latest ON TRUE
      WHERE account.company_id = company.id
    ), '[]'::JSONB),
    'outstanding_debt_amount', COALESCE(outstanding_debt.amount, 0),
    'outstanding_credit_amount', COALESCE(outstanding_credit.amount, 0)
  ) INTO v_result
  FROM public.companies AS company
  LEFT JOIN LATERAL (
    SELECT SUM(transaction.amount - transaction.settled_amount) AS amount
    FROM public.transactions AS transaction
    WHERE transaction.company_id = company.id
      AND transaction.transaction_type = 'withdrawal'
      AND transaction.classification = 'debt'
      AND transaction.status = 'not_received_cash'
      AND transaction.amount > transaction.settled_amount
  ) AS outstanding_debt ON TRUE
  LEFT JOIN LATERAL (
    SELECT SUM(transaction.amount - transaction.settled_amount) AS amount
    FROM public.transactions AS transaction
    WHERE transaction.company_id = company.id
      AND transaction.transaction_type = 'deposit'
      AND transaction.classification = 'credit'
      AND transaction.status = 'not_received_cash'
      AND transaction.amount > transaction.settled_amount
  ) AS outstanding_credit ON TRUE
  WHERE company.id = v_company_id;

  IF v_result IS NULL THEN
    RAISE EXCEPTION 'Company not found';
  END IF;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.settle_outstanding_transaction(
  UUID, NUMERIC, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_outstanding_transaction(
  UUID, NUMERIC, TEXT
) TO authenticated;

REVOKE ALL ON FUNCTION public.settle_outstanding_transaction(UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_outstanding_transaction(UUID)
  TO authenticated;

REVOKE ALL ON FUNCTION public.still_outgoing_outstanding_transaction(
  UUID, NUMERIC, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.still_outgoing_outstanding_transaction(
  UUID, NUMERIC, TEXT
) TO authenticated;

REVOKE ALL ON FUNCTION public.get_financial_balance_summary()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_financial_balance_summary()
  TO authenticated;

NOTIFY pgrst, 'reload schema';
