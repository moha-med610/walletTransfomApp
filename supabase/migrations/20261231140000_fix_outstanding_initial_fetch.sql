-- Repair the outstanding list RPC and reconcile stored classifications without
-- changing transaction status, dates, balances, or historical ledger entries.

UPDATE public.transactions
SET classification = CASE
  WHEN transaction_type = 'withdrawal' AND status = 'not_received_cash'
    THEN 'debt'::transaction_classification
  WHEN transaction_type = 'deposit' AND status = 'not_received_cash'
    THEN 'credit'::transaction_classification
  ELSE 'normal'::transaction_classification
END
WHERE classification IS DISTINCT FROM CASE
  WHEN transaction_type = 'withdrawal' AND status = 'not_received_cash'
    THEN 'debt'::transaction_classification
  WHEN transaction_type = 'deposit' AND status = 'not_received_cash'
    THEN 'credit'::transaction_classification
  ELSE 'normal'::transaction_classification
END;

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
  v_classification transaction_classification;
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
    v_classification := 'debt';
  ELSIF p_kind = 'credit' THEN
    v_transaction_type := 'deposit';
    v_classification := 'credit';
  ELSE
    RAISE EXCEPTION 'Invalid outstanding transaction kind';
  END IF;

  SELECT COALESCE(SUM(t.amount), 0), COUNT(*)::INTEGER
  INTO v_total, v_count
  FROM public.transactions t
  WHERE t.company_id = v_company_id
    AND t.transaction_type = v_transaction_type
    AND t.status = 'not_received_cash'
    AND t.classification = v_classification
    AND (p_account_id IS NULL OR t.wallet_id = p_account_id OR t.instapay_account_id = p_account_id)
    AND (p_date_from IS NULL OR t.original_transaction_date >= p_date_from)
    AND (p_date_to IS NULL OR t.original_transaction_date < p_date_to)
    AND (
      v_search IS NULL
      OR lower(COALESCE(t.customer_name, '')) LIKE '%' || lower(v_search) || '%'
      OR COALESCE(t.customer_phone, '') LIKE '%' || v_search || '%'
    );

  SELECT COALESCE(
    jsonb_agg(items.item ORDER BY items.original_transaction_date DESC),
    '[]'::jsonb
  )
  INTO v_items
  FROM (
    SELECT
      jsonb_build_object(
        'id', t.id,
        'company_id', t.company_id,
        'service_type', t.service_type,
        'transaction_type', t.transaction_type,
        'status', t.status,
        'classification', t.classification,
        'customer_name', t.customer_name,
        'customer_phone', t.customer_phone,
        'amount', t.amount,
        'commission', t.commission,
        'original_transaction_date', t.original_transaction_date,
        'received_at', t.received_at,
        'notes', t.notes,
        'wallet_id', t.wallet_id,
        'instapay_account_id', t.instapay_account_id,
        'account_name', CASE
          WHEN t.service_type = 'wallet' THEN w.name
          ELSE i.name
        END,
        'account_number', CASE
          WHEN t.service_type = 'wallet' THEN w.phone_number
          ELSE i.ipa_address
        END
      ) AS item,
      t.original_transaction_date
    FROM public.transactions t
    LEFT JOIN public.wallets w
      ON t.service_type = 'wallet'
      AND w.id = t.wallet_id
      AND w.company_id = v_company_id
    LEFT JOIN public.instapay_accounts i
      ON t.service_type = 'instapay'
      AND i.id = t.instapay_account_id
      AND i.company_id = v_company_id
    WHERE t.company_id = v_company_id
      AND t.transaction_type = v_transaction_type
      AND t.status = 'not_received_cash'
      AND t.classification = v_classification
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
      CASE WHEN COALESCE(p_sort, 'newest') = 'oldest' THEN t.original_transaction_date END ASC,
      t.id
    LIMIT v_limit OFFSET v_offset
  ) items;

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
        'total_amount', COALESCE(SUM(t.amount), 0),
        'count', COUNT(*)
      )
      FROM public.transactions t
      WHERE t.company_id = v_company_id
        AND t.transaction_type = 'withdrawal'
        AND t.status = 'not_received_cash'
        AND t.classification = 'debt'
    ),
    'credit', (
      SELECT jsonb_build_object(
        'total_amount', COALESCE(SUM(t.amount), 0),
        'count', COUNT(*)
      )
      FROM public.transactions t
      WHERE t.company_id = v_company_id
        AND t.transaction_type = 'deposit'
        AND t.status = 'not_received_cash'
        AND t.classification = 'credit'
    )
  );
END;
$$;
