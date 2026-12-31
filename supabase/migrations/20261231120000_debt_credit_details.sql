-- Add explicit outstanding classifications and server-side debt/credit operations.

CREATE TYPE public.transaction_classification AS ENUM ('debt', 'credit', 'normal');

ALTER TABLE public.transactions
  ADD COLUMN classification transaction_classification NOT NULL DEFAULT 'normal';

UPDATE public.transactions
SET classification = CASE
  WHEN transaction_type = 'withdrawal' THEN 'debt'::transaction_classification
  WHEN transaction_type = 'deposit' THEN 'credit'::transaction_classification
  ELSE 'normal'::transaction_classification
END;

CREATE OR REPLACE FUNCTION public.set_transaction_classification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  NEW.classification := CASE
    WHEN NEW.transaction_type = 'withdrawal' THEN 'debt'::transaction_classification
    WHEN NEW.transaction_type = 'deposit' THEN 'credit'::transaction_classification
    ELSE 'normal'::transaction_classification
  END;
  RETURN NEW;
END;
$$;

CREATE TRIGGER set_transaction_classification_before_write
BEFORE INSERT OR UPDATE OF transaction_type ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.set_transaction_classification();

CREATE INDEX idx_tx_outstanding_company_type
  ON public.transactions(company_id, transaction_type, status, original_transaction_date DESC)
  WHERE status = 'not_received_cash';

CREATE OR REPLACE FUNCTION public.get_outstanding_transactions(
  p_kind TEXT,
  p_search TEXT DEFAULT NULL,
  p_account_id UUID DEFAULT NULL,
  p_date_from TIMESTAMPTZ DEFAULT NULL,
  p_date_to TIMESTAMPTZ DEFAULT NULL,
  p_sort TEXT DEFAULT 'newest',
  p_limit INTEGER DEFAULT 20,
  p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_transaction_type transaction_type;
  v_search TEXT := NULLIF(trim(COALESCE(p_search, '')), '');
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
  v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
  v_items JSONB;
  v_total NUMERIC(14,2);
  v_count INTEGER;
BEGIN
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF NOT public.has_permission('view_balances') THEN
    RAISE EXCEPTION 'Unauthorized to view outstanding transactions';
  END IF;

  IF p_kind = 'debt' THEN
    v_transaction_type := 'withdrawal';
  ELSIF p_kind = 'credit' THEN
    v_transaction_type := 'deposit';
  ELSE
    RAISE EXCEPTION 'Invalid outstanding transaction kind';
  END IF;

  SELECT COALESCE(SUM(t.amount - t.settled_amount), 0), COUNT(*)
  INTO v_total, v_count
  FROM public.transactions t
  WHERE t.company_id = v_company_id
    AND t.transaction_type = v_transaction_type
    AND t.status = 'not_received_cash'
    AND t.amount > t.settled_amount
    AND (p_account_id IS NULL OR t.wallet_id = p_account_id OR t.instapay_account_id = p_account_id)
    AND (p_date_from IS NULL OR t.original_transaction_date >= p_date_from)
    AND (p_date_to IS NULL OR t.original_transaction_date < p_date_to)
    AND (
      v_search IS NULL
      OR lower(COALESCE(t.customer_name, '')) LIKE '%' || lower(v_search) || '%'
      OR COALESCE(t.customer_phone, '') LIKE '%' || v_search || '%'
    );

  SELECT COALESCE(jsonb_agg(row ORDER BY row.original_transaction_date DESC), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT
      t.id,
      t.company_id,
      t.service_type,
      t.transaction_type,
      t.status,
      t.classification,
      t.customer_name,
      t.customer_phone,
      t.amount,
      t.settled_amount,
      t.amount - t.settled_amount AS remaining_amount,
      t.commission,
      t.original_transaction_date,
      t.received_at,
      t.notes,
      t.wallet_id,
      t.instapay_account_id,
      CASE
        WHEN t.service_type = 'wallet' THEN (SELECT w.name FROM public.wallets w WHERE w.id = t.wallet_id)
        ELSE (SELECT i.name FROM public.instapay_accounts i WHERE i.id = t.instapay_account_id)
      END AS account_name,
      CASE
        WHEN t.service_type = 'wallet' THEN (SELECT w.phone_number FROM public.wallets w WHERE w.id = t.wallet_id)
        ELSE (SELECT i.ipa_address FROM public.instapay_accounts i WHERE i.id = t.instapay_account_id)
      END AS account_number,
      t.original_transaction_date
    FROM public.transactions t
    WHERE t.company_id = v_company_id
      AND t.transaction_type = v_transaction_type
      AND t.status = 'not_received_cash'
      AND t.amount > t.settled_amount
      AND (p_account_id IS NULL OR t.wallet_id = p_account_id OR t.instapay_account_id = p_account_id)
      AND (p_date_from IS NULL OR t.original_transaction_date >= p_date_from)
      AND (p_date_to IS NULL OR t.original_transaction_date < p_date_to)
      AND (
        v_search IS NULL
        OR lower(COALESCE(t.customer_name, '')) LIKE '%' || lower(v_search) || '%'
        OR COALESCE(t.customer_phone, '') LIKE '%' || v_search || '%'
      )
    ORDER BY
      CASE WHEN COALESCE(p_sort, 'newest') = 'newest' THEN t.original_transaction_date END DESC,
      CASE WHEN COALESCE(p_sort, 'newest') = 'oldest' THEN t.original_transaction_date END ASC
    LIMIT v_limit OFFSET v_offset
  ) row;

  RETURN jsonb_build_object(
    'items', COALESCE(v_items, '[]'::jsonb),
    'total_amount', COALESCE(v_total, 0),
    'count', COALESCE(v_count, 0),
    'limit', v_limit,
    'offset', v_offset
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_outstanding_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('view_balances') THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  RETURN jsonb_build_object(
    'debt', (
      SELECT jsonb_build_object(
        'total_amount', COALESCE(SUM(amount - settled_amount), 0),
        'count', COUNT(*) FILTER (WHERE amount > settled_amount)
      )
      FROM public.transactions
      WHERE company_id = v_company_id
        AND transaction_type = 'withdrawal'
        AND status = 'not_received_cash'
        AND amount > settled_amount
    ),
    'credit', (
      SELECT jsonb_build_object(
        'total_amount', COALESCE(SUM(amount - settled_amount), 0),
        'count', COUNT(*) FILTER (WHERE amount > settled_amount)
      )
      FROM public.transactions
      WHERE company_id = v_company_id
        AND transaction_type = 'deposit'
        AND status = 'not_received_cash'
        AND amount > settled_amount
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_outstanding_transaction(p_transaction_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_session_id UUID;
  v_tx public.transactions%ROWTYPE;
  v_cash_bal NUMERIC(14,2);
  v_account_bal NUMERIC(14,2);
  v_account_delta NUMERIC(14,2) := 0;
  v_cash_delta NUMERIC(14,2) := 0;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('edit_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to settle or collect transactions';
  END IF;

  SELECT id INTO v_session_id
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open'
  LIMIT 1;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Please open a new financial day before settlement';
  END IF;

  SELECT * INTO v_tx
  FROM public.transactions
  WHERE id = p_transaction_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_tx.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;
  IF v_tx.status <> 'not_received_cash' THEN
    RAISE EXCEPTION 'Transaction is already settled';
  END IF;

  SELECT cash_drawer_balance INTO v_cash_bal
  FROM public.companies
  WHERE id = v_company_id
  FOR UPDATE;

  IF v_tx.transaction_type = 'withdrawal' THEN
    v_account_delta := v_tx.amount;
    v_cash_delta := -(v_tx.amount - v_tx.commission);
  ELSIF v_tx.transaction_type = 'deposit' THEN
    v_account_delta := -v_tx.amount;
    v_cash_delta := v_tx.amount + v_tx.commission;
  ELSIF v_tx.transaction_type = 'transfer' THEN
    v_account_delta := 0;
    v_cash_delta := v_tx.amount + v_tx.commission;
  ELSE
    RAISE EXCEPTION 'Unsupported outstanding transaction type';
  END IF;

  IF v_tx.service_type = 'wallet' THEN
    SELECT current_balance INTO v_account_bal
    FROM public.wallets
    WHERE id = v_tx.wallet_id AND company_id = v_company_id
    FOR UPDATE;
  ELSE
    SELECT current_balance INTO v_account_bal
    FROM public.instapay_accounts
    WHERE id = v_tx.instapay_account_id AND company_id = v_company_id
    FOR UPDATE;
  END IF;
  IF v_account_bal IS NULL THEN
    RAISE EXCEPTION 'Transaction account not found';
  END IF;
  IF v_account_bal + v_account_delta < 0 THEN
    RAISE EXCEPTION 'Insufficient account balance';
  END IF;
  IF v_cash_bal + v_cash_delta < 0 THEN
    RAISE EXCEPTION 'Insufficient cash drawer balance';
  END IF;

  IF v_tx.service_type = 'wallet' THEN
    UPDATE public.wallets
    SET current_balance = v_account_bal + v_account_delta, updated_at = now()
    WHERE id = v_tx.wallet_id AND company_id = v_company_id;
  ELSE
    UPDATE public.instapay_accounts
    SET current_balance = v_account_bal + v_account_delta, updated_at = now()
    WHERE id = v_tx.instapay_account_id AND company_id = v_company_id;
  END IF;

  UPDATE public.companies
  SET cash_drawer_balance = v_cash_bal + v_cash_delta, updated_at = now()
  WHERE id = v_company_id;

  UPDATE public.transactions
  SET status = 'received_cash',
      received_at = now(),
      received_session_id = v_session_id,
      updated_at = now()
  WHERE id = p_transaction_id;

  INSERT INTO public.transaction_status_history (
    company_id, transaction_id, old_status, new_status, changed_by, reason
  ) VALUES (
    v_company_id, p_transaction_id, 'not_received_cash', 'received_cash', auth.uid(),
    CASE v_tx.transaction_type
      WHEN 'withdrawal' THEN 'Debt settled'
      WHEN 'deposit' THEN 'Credit collected'
      ELSE 'Cash received'
    END
  );

  IF v_account_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type, account_id,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, p_transaction_id,
      v_tx.transaction_type::TEXT::ledger_entry_type,
      v_tx.service_type::TEXT::ledger_account_type,
      COALESCE(v_tx.wallet_id, v_tx.instapay_account_id),
      CASE WHEN v_account_delta >= 0 THEN 'debit' ELSE 'credit' END,
      ABS(v_account_delta), v_account_bal + v_account_delta,
      CASE v_tx.transaction_type
        WHEN 'withdrawal' THEN 'Debt settlement account movement'
        WHEN 'deposit' THEN 'Credit collection account movement'
        ELSE 'Transfer account movement'
      END,
      auth.uid()
    );
  END IF;

  IF v_cash_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, p_transaction_id,
      v_tx.transaction_type::TEXT::ledger_entry_type,
      'cash_drawer',
      CASE WHEN v_cash_delta >= 0 THEN 'debit' ELSE 'credit' END,
      ABS(v_cash_delta), v_cash_bal + v_cash_delta,
      CASE v_tx.transaction_type
        WHEN 'withdrawal' THEN 'Debt settlement cash movement'
        WHEN 'deposit' THEN 'Credit collection cash movement'
        ELSE 'Pending transfer cash received'
      END,
      auth.uid()
    );
  END IF;

  IF v_tx.commission > 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, description, created_by
    ) VALUES (
      v_company_id, v_session_id, p_transaction_id, 'commission', 'commission_revenue',
      'credit', v_tx.commission,
      CASE v_tx.transaction_type
        WHEN 'withdrawal' THEN 'Commission realized on debt settlement'
        WHEN 'deposit' THEN 'Commission realized on credit collection'
        ELSE 'Commission realized on received transfer'
      END,
      auth.uid()
    );
  END IF;

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_company_id, auth.uid(),
    CASE v_tx.transaction_type
      WHEN 'withdrawal' THEN 'SETTLE_DEBT'
      WHEN 'deposit' THEN 'COLLECT_CREDIT'
      ELSE 'MARK_TRANSFER_RECEIVED'
    END,
    'transaction', p_transaction_id,
    jsonb_build_object(
      'settled_at', now(),
      'received_session_id', v_session_id,
      'amount', v_tx.amount,
      'account_id', COALESCE(v_tx.wallet_id, v_tx.instapay_account_id)
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_transfer_received(p_transaction_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.settle_outstanding_transaction(p_transaction_id);
END;
$$;
