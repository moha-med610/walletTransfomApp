-- Keep every computed financial_ledger.direction value typed as its enum.
-- The transaction creation RPC was redefined after the original cast repair,
-- and the outstanding settlement RPC introduced the same CASE expressions.
DO $$
DECLARE
  v_create_signature REGPROCEDURE :=
    'public.create_transaction_atomic(public.service_type, public.transaction_type, uuid, text, text, numeric, public.transaction_status, numeric, text, text, text)'::REGPROCEDURE;
  v_settle_signature REGPROCEDURE :=
    'public.settle_outstanding_transaction(uuid)'::REGPROCEDURE;
  v_expression TEXT;
  v_definition TEXT;
  v_fixed_definition TEXT;
BEGIN
  v_definition := pg_get_functiondef(v_create_signature);

  IF position(
    'CASE WHEN v_account_delta >= 0 THEN ''debit'' ELSE ''credit'' END'
    IN v_definition
  ) > 0 THEN
    v_expression :=
      'CASE WHEN v_account_delta >= 0 THEN ''debit'' ELSE ''credit'' END';
  ELSIF position(
    'CASE WHEN v_wallet_delta >= 0 THEN ''debit'' ELSE ''credit'' END'
    IN v_definition
  ) > 0 THEN
    v_expression :=
      'CASE WHEN v_wallet_delta >= 0 THEN ''debit'' ELSE ''credit'' END';
  ELSE
    RAISE EXCEPTION
      'Expected account direction expression not found in %',
      v_create_signature;
  END IF;

  v_fixed_definition := replace(
    v_definition,
    v_expression,
    '(' || v_expression || ')::public.ledger_direction'
  );
  IF v_fixed_definition = v_definition
     AND position(
       '(' || v_expression || ')::public.ledger_direction'
       IN v_definition
     ) = 0 THEN
    RAISE EXCEPTION
      'Could not cast account direction expression in %',
      v_create_signature;
  END IF;

  v_expression :=
    'CASE WHEN v_cash_delta >= 0 THEN ''debit'' ELSE ''credit'' END';
  IF position(v_expression IN v_fixed_definition) > 0 THEN
    v_fixed_definition := replace(
      v_fixed_definition,
      v_expression,
      '(' || v_expression || ')::public.ledger_direction'
    );
  ELSIF position(
    '(' || v_expression || ')::public.ledger_direction'
    IN v_fixed_definition
  ) = 0 THEN
    RAISE EXCEPTION
      'Could not find cash direction expression in %',
      v_create_signature;
  END IF;

  IF v_fixed_definition <> v_definition THEN
    EXECUTE v_fixed_definition;
  END IF;

  v_definition := pg_get_functiondef(v_settle_signature);
  v_fixed_definition := v_definition;

  FOREACH v_expression IN ARRAY ARRAY[
    'CASE WHEN v_account_delta >= 0 THEN ''debit'' ELSE ''credit'' END',
    'CASE WHEN v_cash_delta >= 0 THEN ''debit'' ELSE ''credit'' END'
  ]
  LOOP
    IF position(v_expression IN v_fixed_definition) > 0 THEN
      v_fixed_definition := replace(
        v_fixed_definition,
        v_expression,
        '(' || v_expression || ')::public.ledger_direction'
      );
    ELSIF position(
      '(' || v_expression || ')::public.ledger_direction'
      IN v_fixed_definition
    ) = 0 THEN
      RAISE EXCEPTION
        'Expected ledger direction expression not found in %',
        v_settle_signature;
    END IF;
  END LOOP;

  IF v_fixed_definition <> v_definition THEN
    EXECUTE v_fixed_definition;
  END IF;
END;
$$;
