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
      company.cash_drawer_balance - COALESCE(outstanding_debt.amount, 0),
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
    'outstanding_debt_count', (
      SELECT COUNT(*)
      FROM public.transactions AS transaction
      WHERE transaction.company_id = company.id
        AND transaction.transaction_type = 'withdrawal'
        AND transaction.status = 'not_received_cash'
    ),
    'outstanding_credit_amount', COALESCE((
      SELECT SUM(transaction.amount)
      FROM public.transactions AS transaction
      WHERE transaction.company_id = company.id
        AND transaction.transaction_type = 'deposit'
        AND transaction.status = 'not_received_cash'
    ), 0),
    'outstanding_credit_count', (
      SELECT COUNT(*)
      FROM public.transactions AS transaction
      WHERE transaction.company_id = company.id
        AND transaction.transaction_type = 'deposit'
        AND transaction.status = 'not_received_cash'
    )
  ) INTO v_result
  FROM public.companies AS company
  LEFT JOIN LATERAL (
    SELECT SUM(transaction.amount) AS amount
    FROM public.transactions AS transaction
    WHERE transaction.company_id = company.id
      AND transaction.transaction_type = 'withdrawal'
      AND transaction.status = 'not_received_cash'
  ) AS outstanding_debt ON TRUE
  WHERE company.id = v_company_id;

  IF v_result IS NULL THEN
    RAISE EXCEPTION 'Company not found';
  END IF;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_financial_balance_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_financial_balance_summary() TO authenticated;

NOTIFY pgrst, 'reload schema';
