ALTER TABLE public.financial_sessions
  ADD COLUMN IF NOT EXISTS transaction_report_summary JSONB;

DO $$
DECLARE
  v_constraint RECORD;
BEGIN
  FOR v_constraint IN
    SELECT constraint_row.conname, constraint_row.conrelid::REGCLASS AS table_name
    FROM pg_constraint AS constraint_row
    WHERE constraint_row.contype = 'f'
      AND constraint_row.confrelid = 'public.transactions'::regclass
      AND constraint_row.conrelid IN (
        'public.financial_ledger'::regclass,
        'public.transaction_settlements'::regclass
      )
  LOOP
    EXECUTE format(
      'ALTER TABLE %s DROP CONSTRAINT %I',
      v_constraint.table_name,
      v_constraint.conname
    );
  END LOOP;
END;
$$;

COMMENT ON COLUMN public.financial_ledger.transaction_id IS
  'Historical transaction identifier; retained as a ledger reference after transaction cleanup.';
COMMENT ON COLUMN public.transaction_settlements.transaction_id IS
  'Historical transaction identifier; retained as a settlement reference after transaction cleanup.';

CREATE OR REPLACE FUNCTION public.require_customer_name_for_unreceived_transaction()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.transaction_type IN ('deposit', 'withdrawal')
     AND NEW.status = 'not_received_cash'
     AND NULLIF(BTRIM(NEW.customer_name), '') IS NULL THEN
    RAISE EXCEPTION 'اسم العميل مطلوب في حالة عدم استلام العملية'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS require_customer_name_for_unreceived_transaction
  ON public.transactions;
CREATE TRIGGER require_customer_name_for_unreceived_transaction
  BEFORE INSERT OR UPDATE OF customer_name, status, transaction_type
  ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.require_customer_name_for_unreceived_transaction();

ALTER FUNCTION public.get_financial_report_summary(
  UUID, public.service_type, BOOLEAN
) RENAME TO get_financial_report_summary_live;

CREATE OR REPLACE FUNCTION public.get_financial_report_summary(
  p_session_id UUID DEFAULT NULL,
  p_service_type public.service_type DEFAULT NULL,
  p_all_sessions BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_result JSONB;
  v_saved_summary JSONB;
  v_live_summary JSONB;
  v_closed_session RECORD;
  v_summary_key TEXT := COALESCE(p_service_type::TEXT, 'all');
  v_field TEXT;
  v_adjustment NUMERIC;
BEGIN
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized to view financial reports';
  END IF;

  v_result := public.get_financial_report_summary_live(
    p_session_id, p_service_type, p_all_sessions
  );

  IF p_session_id IS NOT NULL THEN
    SELECT transaction_report_summary -> v_summary_key
    INTO v_saved_summary
    FROM public.financial_sessions
    WHERE id = p_session_id AND company_id = v_company_id AND status = 'closed';

    IF v_saved_summary IS NOT NULL THEN
      FOREACH v_field IN ARRAY ARRAY[
        'cash_in', 'cash_out', 'total_withdrawals', 'total_deposits',
        'transaction_count', 'withdrawal_commissions', 'deposit_commissions',
        'total_commissions'
      ]
      LOOP
        v_result := jsonb_set(
          v_result,
          ARRAY[v_field],
          v_saved_summary -> v_field,
          TRUE
        );
      END LOOP;
    END IF;
    RETURN v_result;
  END IF;

  IF p_all_sessions THEN
    FOR v_closed_session IN
      SELECT id, transaction_report_summary -> v_summary_key AS summary
      FROM public.financial_sessions
      WHERE company_id = v_company_id
        AND status = 'closed'
        AND transaction_report_summary ? v_summary_key
    LOOP
      v_saved_summary := v_closed_session.summary;
      v_live_summary := public.get_financial_report_summary_live(
        v_closed_session.id, p_service_type, FALSE
      );

      FOREACH v_field IN ARRAY ARRAY[
        'cash_in', 'cash_out', 'total_withdrawals', 'total_deposits',
        'transaction_count', 'withdrawal_commissions', 'deposit_commissions',
        'total_commissions'
      ]
      LOOP
        v_adjustment :=
          COALESCE((v_saved_summary ->> v_field)::NUMERIC, 0)
          - COALESCE((v_live_summary ->> v_field)::NUMERIC, 0);
        v_result := jsonb_set(
          v_result,
          ARRAY[v_field],
          TO_JSONB(COALESCE((v_result ->> v_field)::NUMERIC, 0) + v_adjustment),
          TRUE
        );
      END LOOP;
    END LOOP;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_financial_report_summary(
  UUID, public.service_type, BOOLEAN
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_financial_report_summary(
  UUID, public.service_type, BOOLEAN
) TO authenticated;
REVOKE ALL ON FUNCTION public.get_financial_report_summary_live(
  UUID, public.service_type, BOOLEAN
) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.close_financial_session_with_report(
  p_session_id UUID,
  p_closing_cash_drawer NUMERIC,
  p_cash_adjustment_reason TEXT DEFAULT NULL,
  p_account_closings JSONB DEFAULT '[]'::JSONB,
  p_notes TEXT DEFAULT NULL,
  p_report_transaction_snapshots JSONB DEFAULT '[]'::JSONB,
  p_report_settlement_ids UUID[] DEFAULT '{}'::UUID[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_session_open BOOLEAN;
  v_transaction_summary JSONB;
  v_delete_ids UUID[];
  v_deleted_count BIGINT;
  v_snapshot_count BIGINT;
  v_settlement_count BIGINT;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('manage_sessions') THEN
    RAISE EXCEPTION 'Unauthorized to close financial session';
  END IF;
  IF p_session_id IS NULL
     OR jsonb_typeof(COALESCE(p_report_transaction_snapshots, '[]'::JSONB)) <> 'array'
     OR p_report_transaction_snapshots IS NULL THEN
    RAISE EXCEPTION 'Invalid close-day report manifest';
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

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_report_transaction_snapshots) AS snapshot(value)
    WHERE jsonb_typeof(snapshot.value) <> 'object'
       OR snapshot.value ->> 'id' IS NULL
       OR snapshot.value ->> 'updated_at' IS NULL
  ) THEN
    RAISE EXCEPTION 'Invalid transaction in close-day report manifest';
  END IF;

  SELECT COUNT(*)
  INTO v_snapshot_count
  FROM jsonb_array_elements(COALESCE(p_report_transaction_snapshots, '[]'::JSONB));
  IF EXISTS (
    SELECT 1
    FROM public.transactions AS transaction
    WHERE transaction.company_id = v_company_id
      AND (
        transaction.session_id = p_session_id
        OR transaction.received_session_id = p_session_id
        OR EXISTS (
          SELECT 1
          FROM public.transaction_settlements AS settlement
          WHERE settlement.transaction_id = transaction.id
            AND settlement.session_id = p_session_id
        )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(COALESCE(p_report_transaction_snapshots, '[]'::JSONB)) AS snapshot(value)
        WHERE (snapshot.value ->> 'id')::UUID = transaction.id
          AND (snapshot.value ->> 'updated_at')::TIMESTAMPTZ = transaction.updated_at
      )
  ) OR v_snapshot_count <> (
    SELECT COUNT(*)
    FROM public.transactions AS transaction
    WHERE transaction.company_id = v_company_id
      AND (
        transaction.session_id = p_session_id
        OR transaction.received_session_id = p_session_id
        OR EXISTS (
          SELECT 1
          FROM public.transaction_settlements AS settlement
          WHERE settlement.transaction_id = transaction.id
            AND settlement.session_id = p_session_id
        )
      )
  ) THEN
    RAISE EXCEPTION 'Close-day report is stale; refresh and save it again';
  END IF;

  SELECT COUNT(*)
  INTO v_settlement_count
  FROM UNNEST(COALESCE(p_report_settlement_ids, '{}'::UUID[])) AS settlement_id;
  IF EXISTS (
    SELECT 1
    FROM public.transaction_settlements AS settlement
    WHERE settlement.company_id = v_company_id
      AND (
        settlement.session_id = p_session_id
        OR EXISTS (
          SELECT 1
          FROM public.transactions AS transaction
          WHERE transaction.id = settlement.transaction_id
            AND transaction.company_id = v_company_id
            AND (
              transaction.session_id = p_session_id
              OR transaction.received_session_id = p_session_id
              OR EXISTS (
                SELECT 1
                FROM public.transaction_settlements AS same_transaction_settlement
                WHERE same_transaction_settlement.transaction_id = transaction.id
                  AND same_transaction_settlement.session_id = p_session_id
              )
            )
        )
      )
      AND NOT (settlement.id = ANY(COALESCE(p_report_settlement_ids, '{}'::UUID[])))
  ) OR v_settlement_count <> (
    SELECT COUNT(*)
    FROM public.transaction_settlements AS settlement
    WHERE settlement.company_id = v_company_id
      AND (
        settlement.session_id = p_session_id
        OR settlement.transaction_id IN (
          SELECT transaction.id
          FROM public.transactions AS transaction
          WHERE transaction.company_id = v_company_id
            AND (
              transaction.session_id = p_session_id
              OR transaction.received_session_id = p_session_id
              OR EXISTS (
                SELECT 1
                FROM public.transaction_settlements AS same_transaction_settlement
                WHERE same_transaction_settlement.transaction_id = transaction.id
                  AND same_transaction_settlement.session_id = p_session_id
              )
            )
        )
      )
  ) THEN
    RAISE EXCEPTION 'Close-day settlement report is stale; refresh and save it again';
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

REVOKE ALL ON FUNCTION public.close_financial_session(
  NUMERIC, TEXT, JSONB, TEXT
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.close_financial_session_with_report(
  UUID, NUMERIC, TEXT, JSONB, TEXT, JSONB, UUID[]
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_financial_session_with_report(
  UUID, NUMERIC, TEXT, JSONB, TEXT, JSONB, UUID[]
) TO authenticated;

NOTIFY pgrst, 'reload schema';
