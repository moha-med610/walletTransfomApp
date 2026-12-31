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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_transaction_type public.transaction_type;
  v_classification public.transaction_classification;
  v_search TEXT := NULLIF(trim(COALESCE(p_search, '')), '');
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
  v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
  v_items JSONB;
  v_total NUMERIC(14,2);
  v_count INTEGER;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('view_balances') THEN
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

  SELECT
    COALESCE(SUM(transaction.amount - transaction.settled_amount), 0),
    COUNT(*)::INTEGER
  INTO v_total, v_count
  FROM public.transactions AS transaction
  WHERE transaction.company_id = v_company_id
    AND transaction.transaction_type = v_transaction_type
    AND transaction.status = 'not_received_cash'
    AND transaction.classification = v_classification
    AND transaction.amount > transaction.settled_amount
    AND (p_account_id IS NULL
      OR transaction.wallet_id = p_account_id
      OR transaction.instapay_account_id = p_account_id)
    AND (p_date_from IS NULL OR transaction.original_transaction_date >= p_date_from)
    AND (p_date_to IS NULL OR transaction.original_transaction_date < p_date_to)
    AND (
      v_search IS NULL
      OR lower(COALESCE(transaction.customer_name, '')) LIKE '%' || lower(v_search) || '%'
      OR COALESCE(transaction.customer_phone, '') LIKE '%' || v_search || '%'
    );

  SELECT COALESCE(
    jsonb_agg(
      items.item ORDER BY
        CASE WHEN COALESCE(p_sort, 'newest') = 'newest'
          THEN items.original_transaction_date END DESC,
        CASE WHEN COALESCE(p_sort, 'newest') = 'oldest'
          THEN items.original_transaction_date END ASC,
        items.id
    ),
    '[]'::JSONB
  )
  INTO v_items
  FROM (
    SELECT
      transaction.id,
      transaction.original_transaction_date,
      jsonb_build_object(
        'id', transaction.id,
        'company_id', transaction.company_id,
        'service_type', transaction.service_type,
        'transaction_type', transaction.transaction_type,
        'status', transaction.status,
        'classification', transaction.classification,
        'customer_name', transaction.customer_name,
        'customer_phone', transaction.customer_phone,
        'amount', transaction.amount,
        'settled_amount', transaction.settled_amount,
        'remaining_amount', transaction.amount - transaction.settled_amount,
        'commission', transaction.commission,
        'original_transaction_date', transaction.original_transaction_date,
        'received_at', transaction.received_at,
        'notes', transaction.notes,
        'wallet_id', transaction.wallet_id,
        'instapay_account_id', transaction.instapay_account_id,
        'account_name', CASE
          WHEN transaction.service_type = 'wallet' THEN wallet.name
          ELSE instapay.name
        END,
        'account_number', CASE
          WHEN transaction.service_type = 'wallet' THEN wallet.phone_number
          ELSE instapay.ipa_address
        END
      ) AS item
    FROM public.transactions AS transaction
    LEFT JOIN public.wallets AS wallet
      ON transaction.service_type = 'wallet'
      AND wallet.id = transaction.wallet_id
      AND wallet.company_id = v_company_id
    LEFT JOIN public.instapay_accounts AS instapay
      ON transaction.service_type = 'instapay'
      AND instapay.id = transaction.instapay_account_id
      AND instapay.company_id = v_company_id
    WHERE transaction.company_id = v_company_id
      AND transaction.transaction_type = v_transaction_type
      AND transaction.status = 'not_received_cash'
      AND transaction.classification = v_classification
      AND transaction.amount > transaction.settled_amount
      AND (p_account_id IS NULL
        OR transaction.wallet_id = p_account_id
        OR transaction.instapay_account_id = p_account_id)
      AND (p_date_from IS NULL OR transaction.original_transaction_date >= p_date_from)
      AND (p_date_to IS NULL OR transaction.original_transaction_date < p_date_to)
      AND (
        v_search IS NULL
        OR lower(COALESCE(transaction.customer_name, '')) LIKE '%' || lower(v_search) || '%'
        OR COALESCE(transaction.customer_phone, '') LIKE '%' || v_search || '%'
      )
    ORDER BY
      CASE WHEN COALESCE(p_sort, 'newest') = 'newest'
        THEN transaction.original_transaction_date END DESC,
      CASE WHEN COALESCE(p_sort, 'newest') = 'oldest'
        THEN transaction.original_transaction_date END ASC,
      transaction.id
    LIMIT v_limit OFFSET v_offset
  ) AS items;

  RETURN jsonb_build_object(
    'items', COALESCE(v_items, '[]'::JSONB),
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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('view_balances') THEN
    RAISE EXCEPTION 'Unauthorized to view outstanding transactions';
  END IF;

  RETURN jsonb_build_object(
    'debt', (
      SELECT jsonb_build_object(
        'total_amount', COALESCE(SUM(transaction.amount - transaction.settled_amount), 0),
        'count', COUNT(*)
      )
      FROM public.transactions AS transaction
      WHERE transaction.company_id = v_company_id
        AND transaction.transaction_type = 'withdrawal'
        AND transaction.status = 'not_received_cash'
        AND transaction.classification = 'debt'
        AND transaction.amount > transaction.settled_amount
    ),
    'credit', (
      SELECT jsonb_build_object(
        'total_amount', COALESCE(SUM(transaction.amount - transaction.settled_amount), 0),
        'count', COUNT(*)
      )
      FROM public.transactions AS transaction
      WHERE transaction.company_id = v_company_id
        AND transaction.transaction_type = 'deposit'
        AND transaction.status = 'not_received_cash'
        AND transaction.classification = 'credit'
        AND transaction.amount > transaction.settled_amount
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_outstanding_transactions(
  TEXT, TEXT, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER, INTEGER
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_outstanding_transactions(
  TEXT, TEXT, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INTEGER, INTEGER
) TO authenticated;
REVOKE ALL ON FUNCTION public.get_outstanding_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_outstanding_summary() TO authenticated;
