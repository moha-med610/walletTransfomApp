-- Cast CASE results explicitly because PostgreSQL resolves them as TEXT,
-- while financial_ledger.direction is the ledger_direction enum.
DO $$
DECLARE
  v_signature REGPROCEDURE;
  v_expression TEXT;
  v_definition TEXT;
  v_fixed_definition TEXT;
BEGIN
  FOR v_signature, v_expression IN
    SELECT fixes.signature, fixes.expression
    FROM (VALUES
      (
        'public.create_transaction_atomic(public.service_type, public.transaction_type, uuid, text, text, numeric, public.transaction_status, numeric, text, text, text)'::REGPROCEDURE,
        'CASE WHEN v_wallet_delta >= 0 THEN ''debit'' ELSE ''credit'' END'
      ),
      (
        'public.create_transaction_atomic(public.service_type, public.transaction_type, uuid, text, text, numeric, public.transaction_status, numeric, text, text, text)'::REGPROCEDURE,
        'CASE WHEN v_cash_delta >= 0 THEN ''debit'' ELSE ''credit'' END'
      ),
      (
        'public.close_financial_session(numeric, text, jsonb, text)'::REGPROCEDURE,
        'CASE WHEN v_cash_diff >= 0 THEN ''debit'' ELSE ''credit'' END'
      ),
      (
        'public.cancel_transaction_atomic(uuid, text)'::REGPROCEDURE,
        'CASE WHEN v_cash_delta >= 0 THEN ''debit'' ELSE ''credit'' END'
      ),
      (
        'public.cancel_transaction_atomic(uuid, text)'::REGPROCEDURE,
        'CASE WHEN v_wallet_delta >= 0 THEN ''debit'' ELSE ''credit'' END'
      )
    ) AS fixes(signature, expression)
  LOOP
    v_definition := pg_get_functiondef(v_signature);
    v_fixed_definition := replace(
      v_definition,
      v_expression,
      '(' || v_expression || ')::public.ledger_direction'
    );

    IF v_fixed_definition = v_definition THEN
      IF position(
        '(' || v_expression || ')::public.ledger_direction'
        IN v_definition
      ) = 0 THEN
        RAISE EXCEPTION 'Expected ledger direction expression not found in %', v_signature;
      END IF;
    ELSE
      EXECUTE v_fixed_definition;
    END IF;
  END LOOP;
END;
$$;
