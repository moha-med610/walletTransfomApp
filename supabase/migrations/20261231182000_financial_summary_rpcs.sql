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
        AND transaction.amount > transaction.settled_amount
    ),
    'outstanding_credit_amount', COALESCE((
      SELECT SUM(transaction.amount - transaction.settled_amount)
      FROM public.transactions AS transaction
      WHERE transaction.company_id = company.id
        AND transaction.transaction_type = 'deposit'
        AND transaction.status = 'not_received_cash'
        AND transaction.amount > transaction.settled_amount
    ), 0),
    'outstanding_credit_count', (
      SELECT COUNT(*)
      FROM public.transactions AS transaction
      WHERE transaction.company_id = company.id
        AND transaction.transaction_type = 'deposit'
        AND transaction.status = 'not_received_cash'
        AND transaction.amount > transaction.settled_amount
    )
  ) INTO v_result
  FROM public.companies AS company
  LEFT JOIN LATERAL (
    SELECT SUM(transaction.amount - transaction.settled_amount) AS amount
    FROM public.transactions AS transaction
    WHERE transaction.company_id = company.id
      AND transaction.transaction_type = 'withdrawal'
      AND transaction.status = 'not_received_cash'
      AND transaction.amount > transaction.settled_amount
  ) AS outstanding_debt ON TRUE
  WHERE company.id = v_company_id;

  IF v_result IS NULL THEN
    RAISE EXCEPTION 'Company not found';
  END IF;
  RETURN v_result;
END;
$$;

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
  v_cash_in NUMERIC(14,2) := 0;
  v_cash_out NUMERIC(14,2) := 0;
  v_total_withdrawals NUMERIC(14,2) := 0;
  v_total_deposits NUMERIC(14,2) := 0;
  v_transaction_count BIGINT := 0;
  v_withdrawal_commissions NUMERIC(14,2) := 0;
  v_deposit_commissions NUMERIC(14,2) := 0;
  v_total_debt NUMERIC(14,2) := 0;
  v_debt_count BIGINT := 0;
  v_total_credit NUMERIC(14,2) := 0;
  v_credit_count BIGINT := 0;
BEGIN
  IF v_company_id IS NULL
     OR (
       NOT public.has_permission('view_reports')
       AND NOT public.has_permission('view_balances')
       AND NOT public.has_permission('manage_sessions')
     ) THEN
    RAISE EXCEPTION 'Unauthorized to view financial reports';
  END IF;
  IF p_all_sessions AND p_session_id IS NOT NULL THEN
    RAISE EXCEPTION 'Choose either a session or all sessions';
  END IF;
  IF p_session_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.financial_sessions
    WHERE id = p_session_id AND company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'Financial session not found';
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN ledger.direction = 'debit' THEN ledger.amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN ledger.direction = 'credit' THEN ledger.amount ELSE 0 END), 0)
  INTO v_cash_in, v_cash_out
  FROM public.financial_ledger AS ledger
  JOIN public.transactions AS transaction
    ON transaction.id = ledger.transaction_id
   AND transaction.company_id = ledger.company_id
  WHERE ledger.company_id = v_company_id
    AND ledger.account_type = 'cash_drawer'
    AND ledger.transaction_id IS NOT NULL
    AND (p_all_sessions OR ledger.session_id = p_session_id)
    AND (p_service_type IS NULL OR transaction.service_type = p_service_type);

  SELECT
    COALESCE(SUM(CASE WHEN transaction.transaction_type = 'withdrawal'
      THEN transaction.amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN transaction.transaction_type = 'deposit'
      THEN transaction.amount ELSE 0 END), 0),
    COUNT(*)
  INTO v_total_withdrawals, v_total_deposits, v_transaction_count
  FROM public.transactions AS transaction
  WHERE transaction.company_id = v_company_id
    AND transaction.status IN ('received_cash', 'completed')
    AND (
      p_all_sessions
      OR COALESCE(transaction.received_session_id, transaction.session_id) = p_session_id
    )
    AND (p_service_type IS NULL OR transaction.service_type = p_service_type);

  SELECT
    COALESCE(SUM(CASE
      WHEN transaction.transaction_type = 'withdrawal'
        THEN CASE WHEN ledger.direction = 'credit' THEN ledger.amount ELSE -ledger.amount END
      ELSE 0
    END), 0),
    COALESCE(SUM(CASE
      WHEN transaction.transaction_type = 'deposit'
        THEN CASE WHEN ledger.direction = 'credit' THEN ledger.amount ELSE -ledger.amount END
      ELSE 0
    END), 0)
  INTO v_withdrawal_commissions, v_deposit_commissions
  FROM public.financial_ledger AS ledger
  JOIN public.transactions AS transaction
    ON transaction.id = ledger.transaction_id
   AND transaction.company_id = ledger.company_id
  WHERE ledger.company_id = v_company_id
    AND ledger.account_type = 'commission_revenue'
    AND (p_all_sessions OR ledger.session_id = p_session_id)
    AND (p_service_type IS NULL OR transaction.service_type = p_service_type);

  SELECT COALESCE(SUM(transaction.amount - transaction.settled_amount), 0), COUNT(*)
  INTO v_total_debt, v_debt_count
  FROM public.transactions AS transaction
  WHERE transaction.company_id = v_company_id
    AND transaction.transaction_type = 'withdrawal'
    AND transaction.status = 'not_received_cash'
    AND transaction.amount > transaction.settled_amount
    AND (p_service_type IS NULL OR transaction.service_type = p_service_type);

  SELECT COALESCE(SUM(transaction.amount - transaction.settled_amount), 0), COUNT(*)
  INTO v_total_credit, v_credit_count
  FROM public.transactions AS transaction
  WHERE transaction.company_id = v_company_id
    AND transaction.transaction_type = 'deposit'
    AND transaction.status = 'not_received_cash'
    AND transaction.amount > transaction.settled_amount
    AND (p_service_type IS NULL OR transaction.service_type = p_service_type);

  RETURN jsonb_build_object(
    'cash_in', v_cash_in,
    'cash_out', v_cash_out,
    'total_withdrawals', v_total_withdrawals,
    'total_deposits', v_total_deposits,
    'transaction_count', v_transaction_count,
    'withdrawal_commissions', v_withdrawal_commissions,
    'deposit_commissions', v_deposit_commissions,
    'total_commissions', v_withdrawal_commissions + v_deposit_commissions,
    'total_debt', v_total_debt,
    'debt_count', v_debt_count,
    'total_credit', v_total_credit,
    'credit_count', v_credit_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_financial_balance_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_financial_balance_summary() TO authenticated;
REVOKE ALL ON FUNCTION public.get_financial_report_summary(UUID, public.service_type, BOOLEAN)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_financial_report_summary(UUID, public.service_type, BOOLEAN)
  TO authenticated;
