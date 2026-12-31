ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS settled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS settled_by UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS settled_amount NUMERIC(14,2) NOT NULL DEFAULT 0
    CHECK (settled_amount >= 0 AND settled_amount <= amount);

CREATE TABLE IF NOT EXISTS public.transaction_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE RESTRICT,
  session_id UUID NOT NULL REFERENCES public.financial_sessions(id) ON DELETE RESTRICT,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  idempotency_key TEXT NOT NULL,
  settled_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  settled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transaction_settlements_company_idempotency_key_key
    UNIQUE (company_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_transaction_settlements_transaction
  ON public.transaction_settlements (company_id, transaction_id, settled_at, id);

ALTER TABLE public.transaction_settlements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS transaction_settlements_select ON public.transaction_settlements;
CREATE POLICY transaction_settlements_select ON public.transaction_settlements
  FOR SELECT
  USING (
    company_id = public.current_user_company_id()
    AND (
      public.has_permission('view_balances')
      OR public.has_permission('view_reports')
    )
  );
REVOKE ALL ON public.transaction_settlements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.transaction_settlements TO authenticated;

DO $publication$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'transaction_settlements'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.transaction_settlements';
  END IF;
END;
$publication$;

UPDATE public.transactions AS transaction
SET settled_at = COALESCE(transaction.received_at, settlement.changed_at),
    settled_by = settlement.changed_by
FROM (
  SELECT DISTINCT ON (transaction_id)
    transaction_id,
    changed_by,
    changed_at
  FROM public.transaction_status_history
  WHERE old_status = 'not_received_cash'
    AND new_status = 'received_cash'
  ORDER BY transaction_id, changed_at DESC
) AS settlement
WHERE transaction.id = settlement.transaction_id
  AND transaction.settled_at IS NULL;

UPDATE public.transactions AS transaction
SET settled_amount = transaction.amount
WHERE transaction.settled_amount = 0
  AND (
    transaction.status IN ('received_cash', 'completed')
    OR EXISTS (
      SELECT 1
      FROM public.transaction_status_history AS history
      WHERE history.transaction_id = transaction.id
        AND history.new_status IN ('received_cash', 'completed')
    )
  );

INSERT INTO public.transaction_settlements (
  company_id, transaction_id, session_id, amount, idempotency_key,
  settled_by, settled_at
)
SELECT
  transaction.company_id,
  transaction.id,
  COALESCE(transaction.received_session_id, transaction.session_id),
  transaction.amount,
  'historical-settlement-' || transaction.id::TEXT,
  settlement.changed_by,
  COALESCE(transaction.settled_at, settlement.changed_at)
FROM public.transactions AS transaction
JOIN LATERAL (
  SELECT history.changed_by, history.changed_at
  FROM public.transaction_status_history AS history
  WHERE history.transaction_id = transaction.id
    AND history.old_status = 'not_received_cash'
    AND history.new_status IN ('received_cash', 'completed')
  ORDER BY history.changed_at DESC
  LIMIT 1
) AS settlement ON TRUE
WHERE transaction.settled_amount >= transaction.amount
  AND settlement.changed_by IS NOT NULL
ON CONFLICT (company_id, idempotency_key) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_transactions_pending_debt_wallet
  ON public.transactions (company_id, wallet_id)
  INCLUDE (amount)
  WHERE status = 'not_received_cash' AND transaction_type = 'withdrawal';

CREATE INDEX IF NOT EXISTS idx_transactions_pending_debt_instapay
  ON public.transactions (company_id, instapay_account_id)
  INCLUDE (amount)
  WHERE status = 'not_received_cash' AND transaction_type = 'withdrawal';

DO $backfill$
DECLARE
  v_account RECORD;
  v_tx RECORD;
  v_balance NUMERIC(14,2);
  v_delta NUMERIC(14,2);
  v_missing_debt NUMERIC(14,2);
  v_missing_credit NUMERIC(14,2);
  v_final_balance NUMERIC(14,2);
  v_account_type public.ledger_account_type;
  v_account_id UUID;
BEGIN
  FOR v_account IN
    SELECT DISTINCT transaction.company_id, transaction.service_type,
      COALESCE(transaction.wallet_id, transaction.instapay_account_id) AS account_id
    FROM public.transactions AS transaction
    WHERE transaction.status = 'not_received_cash'
      AND transaction.transaction_type IN ('withdrawal', 'deposit')
      AND NOT EXISTS (
        SELECT 1
        FROM public.financial_ledger AS ledger
        WHERE ledger.transaction_id = transaction.id
          AND ledger.account_type IN ('wallet', 'instapay')
      )
    ORDER BY transaction.company_id, transaction.service_type, account_id
  LOOP
    IF v_account.service_type = 'wallet' THEN
      SELECT current_balance INTO v_balance
      FROM public.wallets
      WHERE id = v_account.account_id AND company_id = v_account.company_id
      FOR UPDATE;
    ELSE
      SELECT current_balance INTO v_balance
      FROM public.instapay_accounts
      WHERE id = v_account.account_id AND company_id = v_account.company_id
      FOR UPDATE;
    END IF;
    IF v_balance IS NULL THEN
      RAISE EXCEPTION 'Pending transactions have no company-owned account %', v_account.account_id;
    END IF;

    SELECT
      COALESCE(SUM(transaction.amount) FILTER (
        WHERE transaction.transaction_type = 'withdrawal'
      ), 0),
      COALESCE(SUM(transaction.amount) FILTER (
        WHERE transaction.transaction_type = 'deposit'
      ), 0)
    INTO v_missing_debt, v_missing_credit
    FROM public.transactions AS transaction
    WHERE transaction.company_id = v_account.company_id
      AND transaction.service_type = v_account.service_type
      AND COALESCE(transaction.wallet_id, transaction.instapay_account_id) = v_account.account_id
      AND transaction.status = 'not_received_cash'
      AND transaction.transaction_type IN ('withdrawal', 'deposit')
      AND NOT EXISTS (
        SELECT 1
        FROM public.financial_ledger AS ledger
        WHERE ledger.transaction_id = transaction.id
          AND ledger.account_type IN ('wallet', 'instapay')
      );

    v_final_balance := v_balance + v_missing_debt - v_missing_credit;
    IF v_final_balance < 0 THEN
      RAISE EXCEPTION
        'Cannot recover historical pending transactions for account %: final gross balance would be negative',
        v_account.account_id;
    END IF;
  END LOOP;

  FOR v_tx IN
    SELECT transaction.*
    FROM public.transactions AS transaction
    WHERE transaction.status = 'not_received_cash'
      AND transaction.transaction_type IN ('withdrawal', 'deposit')
      AND NOT EXISTS (
        SELECT 1
        FROM public.financial_ledger AS ledger
        WHERE ledger.transaction_id = transaction.id
          AND ledger.account_type IN ('wallet', 'instapay')
      )
    ORDER BY transaction.company_id, transaction.service_type,
      transaction.wallet_id, transaction.instapay_account_id,
      CASE WHEN transaction.transaction_type = 'withdrawal' THEN 0 ELSE 1 END,
      transaction.created_at, transaction.id
    FOR UPDATE OF transaction
  LOOP
    v_account_type := v_tx.service_type::TEXT::public.ledger_account_type;
    v_account_id := COALESCE(v_tx.wallet_id, v_tx.instapay_account_id);

    IF v_tx.service_type = 'wallet' THEN
      SELECT current_balance INTO v_balance
      FROM public.wallets
      WHERE id = v_account_id AND company_id = v_tx.company_id
      FOR UPDATE;
    ELSE
      SELECT current_balance INTO v_balance
      FROM public.instapay_accounts
      WHERE id = v_account_id AND company_id = v_tx.company_id
      FOR UPDATE;
    END IF;
    IF v_balance IS NULL THEN
      RAISE EXCEPTION 'Pending transaction % has no company-owned account', v_tx.id;
    END IF;

    IF v_tx.transaction_type = 'withdrawal' THEN
      v_delta := v_tx.amount;
    ELSE
      v_delta := -v_tx.amount;
    END IF;

    IF v_tx.service_type = 'wallet' THEN
      UPDATE public.wallets
      SET current_balance = v_balance + v_delta, updated_at = now()
      WHERE id = v_account_id;
    ELSE
      UPDATE public.instapay_accounts
      SET current_balance = v_balance + v_delta, updated_at = now()
      WHERE id = v_account_id;
    END IF;

    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type, account_id,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_tx.company_id, v_tx.session_id, v_tx.id,
      v_tx.transaction_type::TEXT::public.ledger_entry_type,
      v_account_type, v_account_id,
      CASE WHEN v_delta > 0 THEN 'debit'::public.ledger_direction
           ELSE 'credit'::public.ledger_direction END,
      ABS(v_delta), v_balance + v_delta,
      'Pending transaction account movement', v_tx.created_by
    );
  END LOOP;
END;
$backfill$;

CREATE OR REPLACE FUNCTION public.create_transaction_atomic(
  p_service_type public.service_type,
  p_transaction_type public.transaction_type,
  p_account_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_amount NUMERIC(14,2),
  p_status public.transaction_status DEFAULT NULL,
  p_override_commission NUMERIC(14,2) DEFAULT NULL,
  p_override_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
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
  v_existing_id UUID;
  v_transaction_id UUID;
  v_calculated_commission NUMERIC(14,2);
  v_commission NUMERIC(14,2);
  v_status public.transaction_status;
  v_account_balance NUMERIC(14,2);
  v_outstanding_debt NUMERIC(14,2);
  v_cash_balance NUMERIC(14,2);
  v_account_delta NUMERIC(14,2) := 0;
  v_cash_delta NUMERIC(14,2) := 0;
  v_overridden BOOLEAN := FALSE;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('create_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to create transaction';
  END IF;
  IF p_transaction_type NOT IN ('withdrawal', 'deposit') THEN
    RAISE EXCEPTION 'Transfer transactions are no longer supported';
  END IF;
  IF p_amount IS NULL OR ROUND(p_amount, 2) <= 0 THEN
    RAISE EXCEPTION 'Transaction amount must be positive';
  END IF;
  IF p_override_commission IS NOT NULL AND ROUND(p_override_commission, 2) < 0 THEN
    RAISE EXCEPTION 'Commission cannot be negative';
  END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('received_cash', 'not_received_cash') THEN
    RAISE EXCEPTION 'Invalid transaction status';
  END IF;

  PERFORM 1
  FROM public.companies
  WHERE id = v_company_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Company not found';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id
    FROM public.transactions
    WHERE company_id = v_company_id
      AND idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  LIMIT 1;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Please open a new financial day before creating transactions.';
  END IF;

  v_calculated_commission := public.calculate_commission(
    v_company_id, p_transaction_type, ROUND(p_amount, 2)
  );
  v_commission := v_calculated_commission;
  IF p_override_commission IS NOT NULL
     AND ROUND(p_override_commission, 2) <> v_calculated_commission THEN
    IF NOT public.has_permission('override_commission') THEN
      RAISE EXCEPTION 'Unauthorized to override commission';
    END IF;
    IF p_override_reason IS NULL OR length(trim(p_override_reason)) < 2 THEN
      RAISE EXCEPTION 'Override reason is required';
    END IF;
    v_commission := ROUND(p_override_commission, 2);
    v_overridden := TRUE;
  END IF;
  v_status := COALESCE(p_status, 'received_cash'::public.transaction_status);

  IF v_status = 'not_received_cash' THEN
    IF p_transaction_type = 'withdrawal' THEN
      v_account_delta := ROUND(p_amount, 2);
    ELSE
      v_account_delta := -ROUND(p_amount, 2);
    END IF;
  ELSIF p_transaction_type = 'withdrawal' THEN
    v_account_delta := ROUND(p_amount, 2);
    v_cash_delta := -(ROUND(p_amount, 2) - v_commission);
  ELSE
    v_account_delta := -ROUND(p_amount, 2);
    v_cash_delta := ROUND(p_amount, 2) + v_commission;
  END IF;

  SELECT cash_drawer_balance INTO v_cash_balance
  FROM public.companies
  WHERE id = v_company_id;
  SELECT COALESCE(SUM(amount - settled_amount), 0) INTO v_outstanding_debt
  FROM public.transactions
  WHERE company_id = v_company_id
    AND transaction_type = 'withdrawal'
    AND status = 'not_received_cash';
  IF v_status = 'not_received_cash' AND p_transaction_type = 'withdrawal' THEN
    v_outstanding_debt := v_outstanding_debt + ROUND(p_amount, 2);
  END IF;

  IF p_service_type = 'wallet' THEN
    SELECT current_balance INTO v_account_balance
    FROM public.wallets
    WHERE id = p_account_id AND company_id = v_company_id
    FOR UPDATE;
    IF v_account_balance IS NULL THEN
      RAISE EXCEPTION 'Wallet not found in your company';
    END IF;
  ELSE
    SELECT current_balance INTO v_account_balance
    FROM public.instapay_accounts
    WHERE id = p_account_id AND company_id = v_company_id
    FOR UPDATE;
    IF v_account_balance IS NULL THEN
      RAISE EXCEPTION 'InstaPay account not found in your company';
    END IF;
  END IF;
  IF v_account_balance + v_account_delta < 0 THEN
    RAISE EXCEPTION 'Insufficient available account balance';
  END IF;
  IF v_cash_balance + v_cash_delta - v_outstanding_debt < 0 THEN
    RAISE EXCEPTION 'Insufficient available cash drawer balance';
  END IF;

  IF v_account_delta <> 0 THEN
    IF p_service_type = 'wallet' THEN
      UPDATE public.wallets
      SET current_balance = v_account_balance + v_account_delta, updated_at = now()
      WHERE id = p_account_id;
    ELSE
      UPDATE public.instapay_accounts
      SET current_balance = v_account_balance + v_account_delta, updated_at = now()
      WHERE id = p_account_id;
    END IF;
  END IF;
  IF v_cash_delta <> 0 THEN
    UPDATE public.companies
    SET cash_drawer_balance = v_cash_balance + v_cash_delta, updated_at = now()
    WHERE id = v_company_id;
  END IF;

  INSERT INTO public.transactions (
    company_id, session_id, received_session_id, service_type, transaction_type,
    wallet_id, instapay_account_id, customer_name, customer_phone,
    amount, calculated_commission, commission, commission_overridden,
    commission_override_reason, status, original_transaction_date, received_at,
    notes, idempotency_key, created_by
  ) VALUES (
    v_company_id, v_session_id,
    CASE WHEN v_status = 'received_cash' THEN v_session_id ELSE NULL END,
    p_service_type, p_transaction_type,
    CASE WHEN p_service_type = 'wallet' THEN p_account_id ELSE NULL END,
    CASE WHEN p_service_type = 'instapay' THEN p_account_id ELSE NULL END,
    NULLIF(trim(COALESCE(p_customer_name, '')), ''),
    NULLIF(trim(COALESCE(p_customer_phone, '')), ''),
    ROUND(p_amount, 2), v_calculated_commission, v_commission, v_overridden,
    CASE WHEN v_overridden THEN p_override_reason ELSE NULL END,
    v_status, now(),
    CASE WHEN v_status = 'received_cash' THEN now() ELSE NULL END,
    p_notes, p_idempotency_key, v_user_id
  ) RETURNING id INTO v_transaction_id;

  INSERT INTO public.transaction_status_history (
    company_id, transaction_id, old_status, new_status, changed_by
  ) VALUES (v_company_id, v_transaction_id, NULL, v_status, v_user_id);

  IF v_overridden THEN
    INSERT INTO public.transaction_adjustments (
      company_id, transaction_id, field_changed, old_value, new_value,
      reason, adjusted_by
    ) VALUES (
      v_company_id, v_transaction_id, 'commission',
      v_calculated_commission::TEXT, v_commission::TEXT,
      p_override_reason, v_user_id
    );
  END IF;

  IF v_account_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type, account_id,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_transaction_id,
      p_transaction_type::TEXT::public.ledger_entry_type,
      p_service_type::TEXT::public.ledger_account_type, p_account_id,
      CASE WHEN v_account_delta > 0 THEN 'debit'::public.ledger_direction
           ELSE 'credit'::public.ledger_direction END,
      ABS(v_account_delta), v_account_balance + v_account_delta,
      CASE WHEN v_status = 'not_received_cash'
           THEN 'Pending transaction account movement'
           ELSE 'Completed account movement for ' || p_transaction_type::TEXT END,
      v_user_id
    );
  END IF;
  IF v_cash_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_transaction_id,
      p_transaction_type::TEXT::public.ledger_entry_type, 'cash_drawer',
      CASE WHEN v_cash_delta > 0 THEN 'debit'::public.ledger_direction
           ELSE 'credit'::public.ledger_direction END,
      ABS(v_cash_delta), v_cash_balance + v_cash_delta,
      'Completed cash drawer movement for ' || p_transaction_type::TEXT,
      v_user_id
    );
  END IF;
  IF v_status = 'received_cash' AND v_commission > 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_transaction_id,
      'commission', 'commission_revenue', 'credit'::public.ledger_direction,
      v_commission, 'Commission earned on completed ' || p_transaction_type::TEXT,
      v_user_id
    );
  END IF;

  RETURN v_transaction_id;
END;
$$;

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
  v_settled_at TIMESTAMPTZ := now();
  v_amount NUMERIC(14,2);
  v_remaining NUMERIC(14,2);
  v_cash_balance NUMERIC(14,2);
  v_cash_delta NUMERIC(14,2);
  v_outstanding_debt NUMERIC(14,2);
  v_debt_after NUMERIC(14,2);
  v_account_balance NUMERIC(14,2);
  v_account_id UUID;
  v_account_type public.ledger_account_type;
  v_commission_recognized NUMERIC(14,2);
  v_commission_delta NUMERIC(14,2);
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

  PERFORM 1 FROM public.companies WHERE id = v_company_id FOR UPDATE;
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
  WHERE id = p_transaction_id AND company_id = v_company_id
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
  v_new_status := CASE WHEN v_new_settled_amount = v_transaction.amount
    THEN 'received_cash'::public.transaction_status
    ELSE 'not_received_cash'::public.transaction_status
  END;

  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  FOR UPDATE;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Please open a new financial day before settlement';
  END IF;

  SELECT cash_drawer_balance INTO v_cash_balance
  FROM public.companies
  WHERE id = v_company_id;
  SELECT COALESCE(SUM(amount - settled_amount), 0) INTO v_outstanding_debt
  FROM public.transactions
  WHERE company_id = v_company_id
    AND transaction_type = 'withdrawal'
    AND status = 'not_received_cash';
  v_cash_delta := CASE
    WHEN v_transaction.transaction_type = 'withdrawal' THEN -v_amount
    ELSE v_amount
  END;
  v_debt_after := v_outstanding_debt
    - CASE WHEN v_transaction.transaction_type = 'withdrawal' THEN v_amount ELSE 0 END;
  IF v_cash_balance + v_cash_delta - v_debt_after < 0 THEN
    RAISE EXCEPTION 'Insufficient available cash drawer balance';
  END IF;

  IF v_transaction.transaction_type = 'deposit' THEN
    v_account_id := COALESCE(v_transaction.wallet_id, v_transaction.instapay_account_id);
    v_account_type := v_transaction.service_type::TEXT::public.ledger_account_type;
    IF v_transaction.service_type = 'wallet' THEN
      SELECT current_balance INTO v_account_balance
      FROM public.wallets
      WHERE id = v_account_id AND company_id = v_company_id
      FOR UPDATE;
      IF v_account_balance IS NULL THEN
        RAISE EXCEPTION 'Credit wallet not found in your company';
      END IF;
      UPDATE public.wallets
      SET current_balance = v_account_balance + v_amount, updated_at = now()
      WHERE id = v_account_id;
    ELSE
      SELECT current_balance INTO v_account_balance
      FROM public.instapay_accounts
      WHERE id = v_account_id AND company_id = v_company_id
      FOR UPDATE;
      IF v_account_balance IS NULL THEN
        RAISE EXCEPTION 'Credit InstaPay account not found in your company';
      END IF;
      UPDATE public.instapay_accounts
      SET current_balance = v_account_balance + v_amount, updated_at = now()
      WHERE id = v_account_id;
    END IF;
  END IF;

  UPDATE public.companies
  SET cash_drawer_balance = v_cash_balance + v_cash_delta, updated_at = now()
  WHERE id = v_company_id;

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
      received_at = CASE WHEN v_new_status = 'received_cash' THEN v_settled_at ELSE received_at END,
      received_session_id = CASE WHEN v_new_status = 'received_cash' THEN v_session_id ELSE received_session_id END,
      settled_at = v_settled_at,
      settled_by = v_user_id,
      updated_at = v_settled_at
  WHERE id = p_transaction_id;

  IF v_transaction.transaction_type = 'deposit' THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      account_id, direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, p_transaction_id, 'deposit',
      v_account_type, v_account_id, 'debit'::public.ledger_direction,
      v_amount, v_account_balance + v_amount,
      'Credit collection wallet deposit', v_user_id
    );
  END IF;

  INSERT INTO public.financial_ledger (
    company_id, session_id, transaction_id, entry_type, account_type,
    direction, amount, balance_after, description, created_by
  ) VALUES (
    v_company_id, v_session_id, p_transaction_id,
    v_transaction.transaction_type::TEXT::public.ledger_entry_type,
    'cash_drawer',
    CASE WHEN v_cash_delta > 0 THEN 'debit'::public.ledger_direction
         ELSE 'credit'::public.ledger_direction END,
    v_amount, v_cash_balance + v_cash_delta,
    CASE WHEN v_transaction.transaction_type = 'withdrawal'
      THEN 'Debt settlement cash movement'
      ELSE 'Credit collection cash movement'
    END,
    v_user_id
  );

  SELECT COALESCE(SUM(amount), 0) INTO v_commission_recognized
  FROM public.financial_ledger
  WHERE company_id = v_company_id
    AND transaction_id = p_transaction_id
    AND account_type = 'commission_revenue'
    AND direction = 'credit';
  v_commission_delta := CASE
    WHEN v_new_status = 'received_cash'
      THEN GREATEST(0, v_transaction.commission - v_commission_recognized)
    ELSE LEAST(
      GREATEST(0, v_transaction.commission - v_commission_recognized),
      ROUND(v_transaction.commission * v_amount / v_transaction.amount, 2)
    )
  END;
  IF v_commission_delta > 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, description, created_by
    ) VALUES (
      v_company_id, v_session_id, p_transaction_id,
      'commission', 'commission_revenue', 'credit'::public.ledger_direction,
      v_commission_delta,
      CASE WHEN v_transaction.transaction_type = 'withdrawal'
        THEN 'Commission realized on debt settlement'
        ELSE 'Commission realized on credit collection'
      END,
      v_user_id
    );
  END IF;

  IF v_new_status = 'received_cash' THEN
    INSERT INTO public.transaction_status_history (
      company_id, transaction_id, old_status, new_status, changed_by, reason, changed_at
    ) VALUES (
      v_company_id, p_transaction_id, 'not_received_cash', 'received_cash', v_user_id,
      CASE WHEN v_transaction.transaction_type = 'withdrawal'
        THEN 'Debt fully settled'
        ELSE 'Credit fully collected'
      END,
      v_settled_at
    );
  END IF;

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_company_id, v_user_id,
    CASE WHEN v_transaction.transaction_type = 'withdrawal'
      THEN 'SETTLE_DEBT'
      ELSE 'COLLECT_CREDIT'
    END,
    'transaction', p_transaction_id,
    jsonb_build_object(
      'settlement_id', v_settlement_id,
      'settled_at', v_settled_at,
      'settled_by', v_user_id,
      'received_session_id', v_session_id,
      'settlement_amount', v_amount,
      'settled_total', v_new_settled_amount,
      'remaining_amount', v_transaction.amount - v_new_settled_amount,
      'account_id', COALESCE(v_transaction.wallet_id, v_transaction.instapay_account_id)
    )
  );
  RETURN v_settlement_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_outstanding_transaction(p_transaction_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.settle_outstanding_transaction(
    p_transaction_id,
    NULL,
    'legacy-settlement-' || gen_random_uuid()::TEXT
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.edit_pending_transaction_with_commission(
  p_transaction_id UUID,
  p_account_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_amount NUMERIC(14,2),
  p_notes TEXT,
  p_reason TEXT,
  p_commission NUMERIC(14,2)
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
  v_transaction public.transactions%ROWTYPE;
  v_new_amount NUMERIC(14,2);
  v_calculated_commission NUMERIC(14,2);
  v_new_commission NUMERIC(14,2);
  v_overridden BOOLEAN;
  v_old_account_id UUID;
  v_old_balance NUMERIC(14,2);
  v_new_balance NUMERIC(14,2);
  v_outstanding_debt NUMERIC(14,2);
  v_cash_balance NUMERIC(14,2);
  v_old_delta NUMERIC(14,2) := 0;
  v_new_delta NUMERIC(14,2) := 0;
  v_account_type public.ledger_account_type;
  v_adjustment_delta NUMERIC(14,2);
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('edit_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to edit transaction';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 2 THEN
    RAISE EXCEPTION 'Adjustment reason is required';
  END IF;

  PERFORM 1 FROM public.companies WHERE id = v_company_id FOR UPDATE;
  SELECT cash_drawer_balance INTO v_cash_balance
  FROM public.companies WHERE id = v_company_id;
  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  LIMIT 1;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Open a financial day before adjusting an account balance';
  END IF;

  SELECT * INTO v_transaction
  FROM public.transactions
  WHERE id = p_transaction_id AND company_id = v_company_id
  FOR UPDATE;
  IF v_transaction.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;
  IF v_transaction.status <> 'not_received_cash'
     OR v_transaction.transaction_type NOT IN ('withdrawal', 'deposit') THEN
    RAISE EXCEPTION 'Only pending debt or credit transactions can use this edit flow';
  END IF;

  IF v_transaction.service_type = 'wallet' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.wallets
      WHERE id = p_account_id AND company_id = v_company_id
    ) THEN
      RAISE EXCEPTION 'Selected wallet does not belong to your company';
    END IF;
    v_account_type := 'wallet';
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM public.instapay_accounts
      WHERE id = p_account_id AND company_id = v_company_id
    ) THEN
      RAISE EXCEPTION 'Selected InstaPay account does not belong to your company';
    END IF;
    v_account_type := 'instapay';
  END IF;

  v_new_amount := COALESCE(ROUND(p_amount, 2), v_transaction.amount);
  IF v_new_amount <= 0 THEN
    RAISE EXCEPTION 'Transaction amount must be positive';
  END IF;
  IF v_new_amount < v_transaction.settled_amount THEN
    RAISE EXCEPTION 'Edited amount cannot be less than the amount already settled';
  END IF;
  IF COALESCE(v_transaction.wallet_id, v_transaction.instapay_account_id)
       IS DISTINCT FROM p_account_id
     AND v_transaction.settled_amount > 0 THEN
    RAISE EXCEPTION 'Account cannot be changed after a partial settlement';
  END IF;
  IF v_transaction.transaction_type = 'withdrawal' THEN
    SELECT COALESCE(SUM(amount - settled_amount), 0) INTO v_outstanding_debt
    FROM public.transactions
    WHERE company_id = v_company_id
      AND transaction_type = 'withdrawal'
      AND status = 'not_received_cash'
      AND id <> p_transaction_id;
    v_outstanding_debt := v_outstanding_debt
      + v_new_amount - v_transaction.settled_amount;
    IF v_cash_balance - v_outstanding_debt < 0 THEN
      RAISE EXCEPTION 'Insufficient available cash drawer balance for this edit';
    END IF;
  END IF;
  v_calculated_commission := public.calculate_commission(
    v_company_id, v_transaction.transaction_type, v_new_amount
  );
  IF p_commission IS NOT NULL AND ROUND(p_commission, 2) < 0 THEN
    RAISE EXCEPTION 'Commission cannot be negative';
  END IF;
  v_new_commission := COALESCE(ROUND(p_commission, 2), v_calculated_commission);
  v_overridden := v_new_commission <> v_calculated_commission;
  IF v_overridden AND NOT public.has_permission('override_commission') THEN
    RAISE EXCEPTION 'Unauthorized to override commission';
  END IF;

  v_old_account_id := COALESCE(v_transaction.wallet_id, v_transaction.instapay_account_id);
  IF v_transaction.service_type = 'wallet' THEN
    SELECT current_balance INTO v_old_balance
    FROM public.wallets
    WHERE id = v_old_account_id AND company_id = v_company_id
    FOR UPDATE;
  ELSE
    SELECT current_balance INTO v_old_balance
    FROM public.instapay_accounts
    WHERE id = v_old_account_id AND company_id = v_company_id
    FOR UPDATE;
  END IF;
  IF v_old_balance IS NULL THEN
    RAISE EXCEPTION 'Transaction account not found';
  END IF;

  IF v_old_account_id = p_account_id THEN
    v_old_delta := CASE WHEN v_transaction.transaction_type = 'withdrawal'
      THEN v_new_amount - v_transaction.amount
      ELSE v_transaction.amount - v_new_amount
    END;
    v_new_balance := v_old_balance + v_old_delta;
    IF v_new_balance < 0 THEN
      RAISE EXCEPTION 'Insufficient available account balance for this edit';
    END IF;
    IF v_old_delta <> 0 THEN
      IF v_transaction.service_type = 'wallet' THEN
        UPDATE public.wallets
        SET current_balance = v_new_balance, updated_at = now()
        WHERE id = v_old_account_id;
      ELSE
        UPDATE public.instapay_accounts
        SET current_balance = v_new_balance, updated_at = now()
        WHERE id = v_old_account_id;
      END IF;
      INSERT INTO public.financial_ledger (
        company_id, session_id, transaction_id, entry_type, account_type, account_id,
        direction, amount, balance_after, description, created_by
      ) VALUES (
        v_company_id, v_session_id, p_transaction_id, 'adjustment',
        v_account_type, v_old_account_id,
        CASE WHEN v_old_delta > 0 THEN 'debit'::public.ledger_direction
             ELSE 'credit'::public.ledger_direction END,
        ABS(v_old_delta), v_new_balance,
        'Pending transaction edit account movement', v_user_id
      );
    END IF;
  ELSE
    IF v_transaction.service_type = 'wallet' THEN
      SELECT current_balance INTO v_new_balance
      FROM public.wallets
      WHERE id = p_account_id AND company_id = v_company_id
      FOR UPDATE;
    ELSE
      SELECT current_balance INTO v_new_balance
      FROM public.instapay_accounts
      WHERE id = p_account_id AND company_id = v_company_id
      FOR UPDATE;
    END IF;

    v_old_delta := CASE WHEN v_transaction.transaction_type = 'withdrawal'
      THEN -v_transaction.amount ELSE v_transaction.amount END;
    v_new_delta := CASE WHEN v_transaction.transaction_type = 'withdrawal'
      THEN v_new_amount ELSE -v_new_amount END;
    IF v_new_balance IS NULL THEN
      RAISE EXCEPTION 'Selected account was not found';
    END IF;
    IF v_old_balance + v_old_delta < 0 OR v_new_balance + v_new_delta < 0 THEN
      RAISE EXCEPTION 'Insufficient available account balance for this account change';
    END IF;

    IF v_transaction.service_type = 'wallet' THEN
      UPDATE public.wallets
      SET current_balance = v_old_balance + v_old_delta, updated_at = now()
      WHERE id = v_old_account_id;
      UPDATE public.wallets
      SET current_balance = v_new_balance + v_new_delta, updated_at = now()
      WHERE id = p_account_id;
    ELSE
      UPDATE public.instapay_accounts
      SET current_balance = v_old_balance + v_old_delta, updated_at = now()
      WHERE id = v_old_account_id;
      UPDATE public.instapay_accounts
      SET current_balance = v_new_balance + v_new_delta, updated_at = now()
      WHERE id = p_account_id;
    END IF;

    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type, account_id,
      direction, amount, balance_after, description, created_by
    ) VALUES
      (
        v_company_id, v_session_id, p_transaction_id, 'adjustment',
        v_account_type, v_old_account_id,
        CASE WHEN v_old_delta > 0 THEN 'debit'::public.ledger_direction
             ELSE 'credit'::public.ledger_direction END,
        ABS(v_old_delta), v_old_balance + v_old_delta,
        'Pending transaction edit account movement', v_user_id
      ),
      (
        v_company_id, v_session_id, p_transaction_id, 'adjustment',
        v_account_type, p_account_id,
        CASE WHEN v_new_delta > 0 THEN 'debit'::public.ledger_direction
             ELSE 'credit'::public.ledger_direction END,
        ABS(v_new_delta), v_new_balance + v_new_delta,
        'Pending transaction edit account movement', v_user_id
      );
  END IF;

  UPDATE public.transactions
  SET customer_name = NULLIF(trim(COALESCE(p_customer_name, v_transaction.customer_name, '')), ''),
      customer_phone = NULLIF(trim(COALESCE(p_customer_phone, v_transaction.customer_phone, '')), ''),
      amount = v_new_amount,
      calculated_commission = v_calculated_commission,
      commission = v_new_commission,
      commission_overridden = v_overridden,
      commission_override_reason = CASE WHEN v_overridden THEN p_reason ELSE NULL END,
      notes = p_notes,
      wallet_id = CASE WHEN v_transaction.service_type = 'wallet' THEN p_account_id ELSE NULL END,
      instapay_account_id = CASE WHEN v_transaction.service_type = 'instapay' THEN p_account_id ELSE NULL END,
      updated_at = now()
  WHERE id = p_transaction_id;

  INSERT INTO public.transaction_adjustments (
    company_id, transaction_id, field_changed, old_value, new_value, reason, adjusted_by
  ) VALUES (
    v_company_id, p_transaction_id, 'pending_amount',
    v_transaction.amount::TEXT, v_new_amount::TEXT, p_reason, v_user_id
  );
  IF v_transaction.commission IS DISTINCT FROM v_new_commission THEN
    INSERT INTO public.transaction_adjustments (
      company_id, transaction_id, field_changed, old_value, new_value, reason, adjusted_by
    ) VALUES (
      v_company_id, p_transaction_id, 'commission',
      v_transaction.commission::TEXT, v_new_commission::TEXT, p_reason, v_user_id
    );
  END IF;
  IF v_transaction.calculated_commission IS DISTINCT FROM v_calculated_commission THEN
    INSERT INTO public.transaction_adjustments (
      company_id, transaction_id, field_changed, old_value, new_value, reason, adjusted_by
    ) VALUES (
      v_company_id, p_transaction_id, 'calculated_commission',
      v_transaction.calculated_commission::TEXT, v_calculated_commission::TEXT,
      p_reason, v_user_id
    );
  END IF;

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_company_id, v_user_id, 'EDIT_PENDING_TRANSACTION',
    'transaction', p_transaction_id,
    jsonb_build_object(
      'old_amount', v_transaction.amount,
      'new_amount', v_new_amount,
      'old_commission', v_transaction.commission,
      'new_commission', v_new_commission,
      'account_id', p_account_id,
      'reason', p_reason
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.edit_pending_transaction(
  p_transaction_id UUID,
  p_account_id UUID,
  p_customer_name TEXT DEFAULT NULL,
  p_customer_phone TEXT DEFAULT NULL,
  p_amount NUMERIC(14,2) DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.edit_pending_transaction_with_commission(
    p_transaction_id, p_account_id, p_customer_name, p_customer_phone,
    p_amount, p_notes, p_reason, NULL
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_transaction_atomic(
  p_transaction_id UUID,
  p_reason TEXT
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
  v_transaction public.transactions%ROWTYPE;
  v_move RECORD;
  v_balance NUMERIC(14,2);
  v_account_delta NUMERIC(14,2);
  v_cash_net NUMERIC(14,2);
  v_cash_delta NUMERIC(14,2);
  v_cash_balance NUMERIC(14,2);
  v_suspended_drawer_debt NUMERIC(14,2);
  v_commission_net NUMERIC(14,2);
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('cancel_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to cancel transaction';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 2 THEN
    RAISE EXCEPTION 'Cancellation reason is required';
  END IF;

  PERFORM 1 FROM public.companies WHERE id = v_company_id FOR UPDATE;
  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  LIMIT 1;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Open a financial day before cancelling a transaction';
  END IF;

  SELECT * INTO v_transaction
  FROM public.transactions
  WHERE id = p_transaction_id AND company_id = v_company_id
  FOR UPDATE;
  IF v_transaction.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;
  IF v_transaction.status = 'cancelled' THEN
    RAISE EXCEPTION 'Transaction is already cancelled';
  END IF;

  FOR v_move IN
    SELECT ledger.account_type, ledger.account_id,
      SUM(CASE WHEN ledger.direction = 'debit' THEN ledger.amount ELSE -ledger.amount END) AS net_delta
    FROM public.financial_ledger AS ledger
    WHERE ledger.company_id = v_company_id
      AND ledger.transaction_id = p_transaction_id
      AND ledger.account_type IN ('wallet', 'instapay')
      AND ledger.account_id IS NOT NULL
    GROUP BY ledger.account_type, ledger.account_id
    HAVING SUM(CASE WHEN ledger.direction = 'debit' THEN ledger.amount ELSE -ledger.amount END) <> 0
  LOOP
    v_account_delta := -v_move.net_delta;
    IF v_move.account_type = 'wallet' THEN
      SELECT current_balance INTO v_balance
      FROM public.wallets
      WHERE id = v_move.account_id AND company_id = v_company_id
      FOR UPDATE;
    ELSE
      SELECT current_balance INTO v_balance
      FROM public.instapay_accounts
      WHERE id = v_move.account_id AND company_id = v_company_id
      FOR UPDATE;
    END IF;
    IF v_balance IS NULL OR v_balance + v_account_delta < 0 THEN
      RAISE EXCEPTION 'Cancellation would make an account balance unavailable';
    END IF;

    IF v_move.account_type = 'wallet' THEN
      UPDATE public.wallets
      SET current_balance = v_balance + v_account_delta, updated_at = now()
      WHERE id = v_move.account_id;
    ELSE
      UPDATE public.instapay_accounts
      SET current_balance = v_balance + v_account_delta, updated_at = now()
      WHERE id = v_move.account_id;
    END IF;
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type, account_id,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, p_transaction_id, 'reversal',
      v_move.account_type, v_move.account_id,
      CASE WHEN v_account_delta > 0 THEN 'debit'::public.ledger_direction
           ELSE 'credit'::public.ledger_direction END,
      ABS(v_account_delta), v_balance + v_account_delta,
      'Reversal: ' || p_reason, v_user_id
    );
  END LOOP;

  SELECT COALESCE(SUM(
    CASE WHEN direction = 'debit' THEN amount ELSE -amount END
  ), 0) INTO v_cash_net
  FROM public.financial_ledger
  WHERE company_id = v_company_id
    AND transaction_id = p_transaction_id
    AND account_type = 'cash_drawer';
  v_cash_delta := -v_cash_net;
  IF v_cash_delta <> 0 THEN
    SELECT cash_drawer_balance INTO v_cash_balance
    FROM public.companies
    WHERE id = v_company_id;
    SELECT COALESCE(SUM(amount - settled_amount), 0) INTO v_suspended_drawer_debt
    FROM public.transactions
    WHERE company_id = v_company_id
      AND transaction_type = 'withdrawal'
      AND status = 'not_received_cash';
    IF v_cash_balance + v_cash_delta - v_suspended_drawer_debt < 0 THEN
      RAISE EXCEPTION 'Cancellation would make available drawer balance negative';
    END IF;
    UPDATE public.companies
    SET cash_drawer_balance = v_cash_balance + v_cash_delta, updated_at = now()
    WHERE id = v_company_id;
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, p_transaction_id, 'reversal', 'cash_drawer',
      CASE WHEN v_cash_delta > 0 THEN 'debit'::public.ledger_direction
           ELSE 'credit'::public.ledger_direction END,
      ABS(v_cash_delta), v_cash_balance + v_cash_delta,
      'Reversal: ' || p_reason, v_user_id
    );
  END IF;

  SELECT COALESCE(SUM(
    CASE WHEN direction = 'credit' THEN amount ELSE -amount END
  ), 0) INTO v_commission_net
  FROM public.financial_ledger
  WHERE company_id = v_company_id
    AND transaction_id = p_transaction_id
    AND account_type = 'commission_revenue';
  IF v_commission_net <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, description, created_by
    ) VALUES (
      v_company_id, v_session_id, p_transaction_id, 'reversal', 'commission_revenue',
      CASE WHEN v_commission_net > 0 THEN 'debit'::public.ledger_direction
           ELSE 'credit'::public.ledger_direction END,
      ABS(v_commission_net), 'Commission reversal: ' || p_reason, v_user_id
    );
  END IF;

  INSERT INTO public.transaction_status_history (
    company_id, transaction_id, old_status, new_status, changed_by, reason
  ) VALUES (
    v_company_id, p_transaction_id, v_transaction.status, 'cancelled', v_user_id, p_reason
  );
  UPDATE public.transactions
  SET status = 'cancelled', updated_at = now()
  WHERE id = p_transaction_id;

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_company_id, v_user_id, 'CANCEL_TRANSACTION', 'transaction', p_transaction_id,
    jsonb_build_object('reason', p_reason, 'amount', v_transaction.amount)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_transaction_atomic(
  public.service_type, public.transaction_type, UUID, TEXT, TEXT, NUMERIC,
  public.transaction_status, NUMERIC, TEXT, TEXT, TEXT
) TO authenticated;
REVOKE ALL ON FUNCTION public.settle_outstanding_transaction(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_outstanding_transaction(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.settle_outstanding_transaction(UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_outstanding_transaction(UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.edit_pending_transaction_with_commission(
  UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT, NUMERIC
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.edit_pending_transaction(
  UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_transaction_atomic(UUID, TEXT) TO authenticated;
