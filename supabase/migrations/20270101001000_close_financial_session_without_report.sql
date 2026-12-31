CREATE OR REPLACE FUNCTION public.close_financial_session_and_cleanup(
  p_session_id UUID,
  p_closing_cash_drawer NUMERIC,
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
  v_session_open BOOLEAN;
  v_open_session_count BIGINT;
  v_transaction_summary JSONB;
  v_delete_ids UUID[];
  v_deleted_count BIGINT;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('manage_sessions') THEN
    RAISE EXCEPTION 'Unauthorized to close financial session';
  END IF;
  IF p_session_id IS NULL THEN
    RAISE EXCEPTION 'Invalid financial session';
  END IF;

  PERFORM 1 FROM public.companies WHERE id = v_company_id FOR UPDATE;
  SELECT status = 'open'
  INTO v_session_open
  FROM public.financial_sessions
  WHERE id = p_session_id AND company_id = v_company_id
  FOR UPDATE;
  IF v_session_open IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Financial session is not open or does not belong to your company';
  END IF;
  SELECT COUNT(*)
  INTO v_open_session_count
  FROM public.financial_sessions
  WHERE company_id = v_company_id AND status = 'open';
  IF v_open_session_count <> 1 THEN
    RAISE EXCEPTION 'Company must have exactly one active financial session';
  END IF;

  SELECT COALESCE(
    ARRAY_AGG(transaction.id ORDER BY transaction.id),
    '{}'::UUID[]
  )
  INTO v_delete_ids
  FROM public.transactions AS transaction
  WHERE transaction.company_id = v_company_id
    AND COALESCE(transaction.received_session_id, transaction.session_id) = p_session_id
    AND transaction.status IN ('received_cash', 'completed');

  v_transaction_summary := JSONB_BUILD_OBJECT(
    'all',
    public.get_financial_report_summary_live(p_session_id, NULL, FALSE),
    'wallet',
    public.get_financial_report_summary_live(p_session_id, 'wallet', FALSE),
    'instapay',
    public.get_financial_report_summary_live(p_session_id, 'instapay', FALSE)
  );
  UPDATE public.financial_sessions
  SET transaction_report_summary = v_transaction_summary
  WHERE id = p_session_id AND company_id = v_company_id;

  PERFORM public.close_financial_session(
    p_closing_cash_drawer,
    p_cash_adjustment_reason,
    p_account_closings,
    p_notes
  );

  IF CARDINALITY(v_delete_ids) > 0 THEN
    DELETE FROM public.transactions
    WHERE company_id = v_company_id
      AND id = ANY(v_delete_ids)
      AND COALESCE(received_session_id, session_id) = p_session_id
      AND status IN ('received_cash', 'completed');
    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
    IF v_deleted_count <> CARDINALITY(v_delete_ids) THEN
      RAISE EXCEPTION 'Completed transaction cleanup was incomplete';
    END IF;

    INSERT INTO public.audit_logs (
      company_id, actor_id, action, entity_type, entity_id, metadata
    ) VALUES (
      v_company_id,
      auth.uid(),
      'PURGE_COMPLETED_TRANSACTIONS',
      'financial_session',
      p_session_id,
      JSONB_BUILD_OBJECT('deleted_count', v_deleted_count)
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.close_financial_session_and_cleanup(
  UUID, NUMERIC, TEXT, JSONB, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_financial_session_and_cleanup(
  UUID, NUMERIC, TEXT, JSONB, TEXT
) TO authenticated;

NOTIFY pgrst, 'reload schema';
