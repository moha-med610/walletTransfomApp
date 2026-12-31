-- Active system supports only withdrawal and deposit. Historical transfer rows remain
-- readable for audit, but no create or settlement RPC accepts them.

DELETE FROM public.commission_rules
WHERE transaction_type = 'transfer';

CREATE OR REPLACE FUNCTION public.set_transaction_classification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NEW.transaction_type = 'transfer' THEN
    RAISE EXCEPTION 'Transfer transactions are no longer supported';
  END IF;
  NEW.classification := CASE
    WHEN NEW.transaction_type = 'withdrawal' AND NEW.status = 'not_received_cash'
      THEN 'debt'::transaction_classification
    WHEN NEW.transaction_type = 'deposit' AND NEW.status = 'not_received_cash'
      THEN 'credit'::transaction_classification
    ELSE 'normal'::transaction_classification
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_transaction_classification_before_write ON public.transactions;
CREATE TRIGGER set_transaction_classification_before_write
BEFORE INSERT OR UPDATE OF transaction_type, status ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.set_transaction_classification();

CREATE OR REPLACE FUNCTION public.create_transaction_atomic(
  p_service_type service_type,
  p_transaction_type transaction_type,
  p_account_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_amount NUMERIC(14,2),
  p_status transaction_status DEFAULT NULL,
  p_override_commission NUMERIC(14,2) DEFAULT NULL,
  p_override_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_session_id UUID;
  v_existing_id UUID;
  v_calc_comm NUMERIC(14,2);
  v_final_comm NUMERIC(14,2);
  v_final_status transaction_status;
  v_tx_id UUID;
  v_account_bal NUMERIC(14,2);
  v_cash_bal NUMERIC(14,2);
  v_account_delta NUMERIC(14,2) := 0;
  v_cash_delta NUMERIC(14,2) := 0;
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
  IF p_status IS NOT NULL AND p_status NOT IN ('received_cash', 'not_received_cash') THEN
    RAISE EXCEPTION 'Invalid transaction status';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id
    FROM public.transactions
    WHERE idempotency_key = p_idempotency_key
      AND company_id = v_company_id;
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

  v_calc_comm := public.calculate_commission(
    v_company_id,
    p_transaction_type,
    ROUND(p_amount, 2)
  );
  v_final_comm := v_calc_comm;
  IF p_override_commission IS NOT NULL
     AND ROUND(p_override_commission, 2) <> v_calc_comm THEN
    IF NOT public.has_permission('override_commission') THEN
      RAISE EXCEPTION 'Unauthorized to override commission';
    END IF;
    IF p_override_reason IS NULL OR length(trim(p_override_reason)) < 2 THEN
      RAISE EXCEPTION 'Override reason is required';
    END IF;
    v_final_comm := ROUND(p_override_commission, 2);
  END IF;

  v_final_status := COALESCE(p_status, 'received_cash');

  IF v_final_status = 'received_cash' THEN
    IF p_transaction_type = 'withdrawal' THEN
      v_account_delta := ROUND(p_amount, 2);
      v_cash_delta := -(ROUND(p_amount, 2) - v_final_comm);
    ELSE
      v_account_delta := -ROUND(p_amount, 2);
      v_cash_delta := ROUND(p_amount, 2) + v_final_comm;
    END IF;
  END IF;

  SELECT cash_drawer_balance INTO v_cash_bal
  FROM public.companies
  WHERE id = v_company_id
  FOR UPDATE;

  IF p_service_type = 'wallet' THEN
    SELECT current_balance INTO v_account_bal
    FROM public.wallets
    WHERE id = p_account_id AND company_id = v_company_id
    FOR UPDATE;
  ELSE
    SELECT current_balance INTO v_account_bal
    FROM public.instapay_accounts
    WHERE id = p_account_id AND company_id = v_company_id
    FOR UPDATE;
  END IF;
  IF v_account_bal IS NULL THEN
    RAISE EXCEPTION 'Selected account was not found';
  END IF;
  IF v_account_bal + v_account_delta < 0 THEN
    RAISE EXCEPTION 'Insufficient account balance';
  END IF;
  IF v_cash_bal + v_cash_delta < 0 THEN
    RAISE EXCEPTION 'Insufficient cash drawer balance';
  END IF;

  IF v_account_delta <> 0 THEN
    IF p_service_type = 'wallet' THEN
      UPDATE public.wallets
      SET current_balance = v_account_bal + v_account_delta, updated_at = now()
      WHERE id = p_account_id;
    ELSE
      UPDATE public.instapay_accounts
      SET current_balance = v_account_bal + v_account_delta, updated_at = now()
      WHERE id = p_account_id;
    END IF;
  END IF;
  IF v_cash_delta <> 0 THEN
    UPDATE public.companies
    SET cash_drawer_balance = v_cash_bal + v_cash_delta, updated_at = now()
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
    CASE WHEN v_final_status = 'received_cash' THEN v_session_id ELSE NULL END,
    p_service_type, p_transaction_type,
    CASE WHEN p_service_type = 'wallet' THEN p_account_id ELSE NULL END,
    CASE WHEN p_service_type = 'instapay' THEN p_account_id ELSE NULL END,
    NULLIF(trim(COALESCE(p_customer_name, '')), ''),
    NULLIF(trim(COALESCE(p_customer_phone, '')), ''),
    ROUND(p_amount, 2), v_calc_comm, v_final_comm,
    p_override_commission IS NOT NULL AND ROUND(p_override_commission, 2) <> v_calc_comm,
    p_override_reason,
    v_final_status, now(),
    CASE WHEN v_final_status = 'received_cash' THEN now() ELSE NULL END,
    p_notes, p_idempotency_key, auth.uid()
  ) RETURNING id INTO v_tx_id;

  INSERT INTO public.transaction_status_history (
    company_id, transaction_id, old_status, new_status, changed_by
  ) VALUES (
    v_company_id, v_tx_id, NULL, v_final_status, auth.uid()
  );

  IF v_account_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type, account_id,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_tx_id,
      p_transaction_type::TEXT::ledger_entry_type,
      p_service_type::TEXT::ledger_account_type, p_account_id,
      CASE WHEN v_account_delta >= 0 THEN 'debit' ELSE 'credit' END,
      ABS(v_account_delta), v_account_bal + v_account_delta,
      'Completed account movement for ' || p_transaction_type::TEXT,
      auth.uid()
    );
  END IF;

  IF v_cash_delta <> 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, balance_after, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_tx_id,
      p_transaction_type::TEXT::ledger_entry_type,
      'cash_drawer',
      CASE WHEN v_cash_delta >= 0 THEN 'debit' ELSE 'credit' END,
      ABS(v_cash_delta), v_cash_bal + v_cash_delta,
      'Completed cash drawer movement for ' || p_transaction_type::TEXT,
      auth.uid()
    );
  END IF;

  IF v_final_status = 'received_cash' AND v_final_comm > 0 THEN
    INSERT INTO public.financial_ledger (
      company_id, session_id, transaction_id, entry_type, account_type,
      direction, amount, description, created_by
    ) VALUES (
      v_company_id, v_session_id, v_tx_id, 'commission', 'commission_revenue',
      'credit', v_final_comm,
      'Commission earned on completed ' || p_transaction_type::TEXT,
      auth.uid()
    );
  END IF;

  RETURN v_tx_id;
END;
$$;

-- Existing transfer creation RPC compatibility: always reject.
CREATE OR REPLACE FUNCTION public.mark_transfer_received(p_transaction_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
BEGIN
  SELECT * INTO v_tx
  FROM public.transactions
  WHERE id = p_transaction_id;
  IF v_tx.id IS NULL OR v_tx.transaction_type NOT IN ('withdrawal', 'deposit') THEN
    RAISE EXCEPTION 'Transfer transactions are no longer supported';
  END IF;
  PERFORM public.settle_outstanding_transaction(p_transaction_id);
END;
$$;

-- Replace settlement so transfer is impossible and duplicate calls are rejected atomically.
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
  IF v_tx.transaction_type NOT IN ('withdrawal', 'deposit') THEN
    RAISE EXCEPTION 'Transfer transactions are no longer supported';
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
  ELSE
    v_account_delta := -v_tx.amount;
    v_cash_delta := v_tx.amount + v_tx.commission;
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
    WHERE id = v_tx.wallet_id;
  ELSE
    UPDATE public.instapay_accounts
    SET current_balance = v_account_bal + v_account_delta, updated_at = now()
    WHERE id = v_tx.instapay_account_id;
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
      ELSE 'Credit collected'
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
        ELSE 'Credit collection account movement'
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
        ELSE 'Credit collection cash movement'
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
        ELSE 'Commission realized on credit collection'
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
      ELSE 'COLLECT_CREDIT'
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

-- Reconcile pending transactions that may have received completed creation movements.
DO $$
DECLARE
  v_tx RECORD;
  v_account_bal NUMERIC(14,2);
  v_cash_bal NUMERIC(14,2);
  v_account_delta NUMERIC(14,2);
  v_cash_delta NUMERIC(14,2);
BEGIN
  FOR v_tx IN
    SELECT t.*
    FROM public.transactions t
    WHERE t.status = 'not_received_cash'
      AND t.transaction_type IN ('withdrawal', 'deposit')
      AND EXISTS (
        SELECT 1
        FROM public.financial_ledger l
        WHERE l.transaction_id = t.id
          AND l.entry_type = t.transaction_type::TEXT::ledger_entry_type
          AND l.description LIKE 'Completed %'
      )
  LOOP
    IF v_tx.transaction_type = 'withdrawal' THEN
      v_account_delta := -v_tx.amount;
      v_cash_delta := v_tx.amount - v_tx.commission;
    ELSE
      v_account_delta := v_tx.amount;
      v_cash_delta := -(v_tx.amount + v_tx.commission);
    END IF;

    IF v_tx.service_type = 'wallet' THEN
      SELECT current_balance INTO v_account_bal
      FROM public.wallets
      WHERE id = v_tx.wallet_id AND company_id = v_tx.company_id
      FOR UPDATE;
      IF v_account_bal IS NOT NULL THEN
        UPDATE public.wallets
        SET current_balance = GREATEST(0, v_account_bal + v_account_delta),
            updated_at = now()
        WHERE id = v_tx.wallet_id;
      END IF;
    ELSE
      SELECT current_balance INTO v_account_bal
      FROM public.instapay_accounts
      WHERE id = v_tx.instapay_account_id AND company_id = v_tx.company_id
      FOR UPDATE;
      IF v_account_bal IS NOT NULL THEN
        UPDATE public.instapay_accounts
        SET current_balance = GREATEST(0, v_account_bal + v_account_delta),
            updated_at = now()
        WHERE id = v_tx.instapay_account_id;
      END IF;
    END IF;

    SELECT cash_drawer_balance INTO v_cash_bal
    FROM public.companies
    WHERE id = v_tx.company_id
    FOR UPDATE;
    IF v_cash_bal IS NOT NULL THEN
      UPDATE public.companies
      SET cash_drawer_balance = GREATEST(0, v_cash_bal + v_cash_delta),
          updated_at = now()
      WHERE id = v_tx.company_id;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.financial_ledger
      WHERE transaction_id = v_tx.id
        AND description = 'Reconciliation reversal of incorrect completed pending movement'
    ) THEN
      INSERT INTO public.financial_ledger (
        company_id, session_id, transaction_id, entry_type, account_type, account_id,
        direction, amount, balance_after, description, created_by
      ) VALUES (
        v_tx.company_id, v_tx.session_id, v_tx.id, 'reversal',
        v_tx.service_type::TEXT::ledger_account_type,
        COALESCE(v_tx.wallet_id, v_tx.instapay_account_id),
        CASE WHEN v_account_delta >= 0 THEN 'debit' ELSE 'credit' END,
        ABS(v_account_delta),
        GREATEST(0, v_account_bal + v_account_delta),
        'Reconciliation reversal of incorrect completed pending movement',
        v_tx.created_by
      );

      INSERT INTO public.financial_ledger (
        company_id, session_id, transaction_id, entry_type, account_type,
        direction, amount, balance_after, description, created_by
      ) VALUES (
        v_tx.company_id, v_tx.session_id, v_tx.id, 'reversal', 'cash_drawer',
        CASE WHEN v_cash_delta >= 0 THEN 'debit' ELSE 'credit' END,
        ABS(v_cash_delta),
        GREATEST(0, v_cash_bal + v_cash_delta),
        'Reconciliation reversal of incorrect completed pending movement',
        v_tx.created_by
      );

      IF v_tx.commission > 0 THEN
        INSERT INTO public.financial_ledger (
          company_id, session_id, transaction_id, entry_type, account_type,
          direction, amount, description, created_by
        ) VALUES (
          v_tx.company_id, v_tx.session_id, v_tx.id, 'reversal', 'commission_revenue',
          'debit', v_tx.commission,
          'Reconciliation reversal of commission collected before settlement',
          v_tx.created_by
        );
      END IF;

      INSERT INTO public.audit_logs (
        company_id, actor_id, action, entity_type, entity_id, metadata
      ) VALUES (
        v_tx.company_id, v_tx.created_by, 'RECONCILE_PENDING_TRANSACTION',
        'transaction', v_tx.id,
        jsonb_build_object(
          'classification', CASE v_tx.transaction_type
            WHEN 'withdrawal' THEN 'debt'
            ELSE 'credit'
          END,
          'reconciled_at', now()
        )
      );
    END IF;
  END LOOP;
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
SET search_path = public
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_tx public.transactions%ROWTYPE;
  v_new_amount NUMERIC(14,2);
  v_new_commission NUMERIC(14,2);
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('edit_transactions') THEN
    RAISE EXCEPTION 'Unauthorized to edit transaction';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 2 THEN
    RAISE EXCEPTION 'Adjustment reason is required';
  END IF;
  SELECT * INTO v_tx
  FROM public.transactions
  WHERE id = p_transaction_id AND company_id = v_company_id
  FOR UPDATE;
  IF v_tx.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;
  IF v_tx.status <> 'not_received_cash' THEN
    RAISE EXCEPTION 'Only pending debt or credit transactions can use this edit flow';
  END IF;
  IF v_tx.transaction_type NOT IN ('withdrawal', 'deposit') THEN
    RAISE EXCEPTION 'Historical transfer transactions cannot be edited';
  END IF;
  IF v_tx.service_type = 'wallet'
     AND NOT EXISTS (
       SELECT 1 FROM public.wallets
       WHERE id = p_account_id AND company_id = v_company_id
     ) THEN
    RAISE EXCEPTION 'Selected wallet does not belong to your company';
  END IF;
  IF v_tx.service_type = 'instapay'
     AND NOT EXISTS (
       SELECT 1 FROM public.instapay_accounts
       WHERE id = p_account_id AND company_id = v_company_id
     ) THEN
    RAISE EXCEPTION 'Selected InstaPay account does not belong to your company';
  END IF;

  v_new_amount := COALESCE(ROUND(p_amount, 2), v_tx.amount);
  IF v_new_amount <= 0 THEN
    RAISE EXCEPTION 'Transaction amount must be positive';
  END IF;
  v_new_commission := public.calculate_commission(
    v_company_id,
    v_tx.transaction_type,
    v_new_amount
  );

  UPDATE public.transactions
  SET
    customer_name = NULLIF(trim(COALESCE(p_customer_name, v_tx.customer_name, '')), ''),
    customer_phone = NULLIF(trim(COALESCE(p_customer_phone, v_tx.customer_phone, '')), ''),
    amount = v_new_amount,
    calculated_commission = v_new_commission,
    commission = v_new_commission,
    commission_overridden = FALSE,
    commission_override_reason = NULL,
    notes = p_notes,
    wallet_id = CASE WHEN v_tx.service_type = 'wallet' THEN p_account_id ELSE v_tx.wallet_id END,
    instapay_account_id = CASE WHEN v_tx.service_type = 'instapay' THEN p_account_id ELSE v_tx.instapay_account_id END,
    updated_at = now()
  WHERE id = p_transaction_id;

  INSERT INTO public.transaction_adjustments (
    company_id, transaction_id, field_changed, old_value, new_value,
    reason, adjusted_by
  ) VALUES (
    v_company_id, p_transaction_id, 'pending_amount',
    v_tx.amount::TEXT, v_new_amount::TEXT,
    p_reason, auth.uid()
  );

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_company_id, auth.uid(), 'EDIT_PENDING_TRANSACTION',
    'transaction', p_transaction_id,
    jsonb_build_object(
      'old_amount', v_tx.amount,
      'new_amount', v_new_amount,
      'account_id', p_account_id,
      'reason', p_reason
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.save_commission_rules(
  p_withdrawal JSONB,
  p_deposit JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_user_id UUID := auth.uid();
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('manage_commissions') THEN
    RAISE EXCEPTION 'Unauthorized to manage commission rules';
  END IF;
  IF jsonb_typeof(p_withdrawal) <> 'object'
     OR jsonb_object_length(p_withdrawal) <> 4
     OR NOT (p_withdrawal ? 'belowThresholdAmount')
     OR NOT (p_withdrawal ? 'belowThresholdFee')
     OR NOT (p_withdrawal ? 'stepAmount')
     OR NOT (p_withdrawal ? 'stepFee') THEN
    RAISE EXCEPTION 'Invalid withdrawal commission configuration';
  END IF;
  IF jsonb_typeof(p_deposit) <> 'object'
     OR jsonb_object_length(p_deposit) <> 2
     OR NOT (p_deposit ? 'freeAboveAmount')
     OR NOT (p_deposit ? 'feeAtOrBelow') THEN
    RAISE EXCEPTION 'Invalid deposit commission configuration';
  END IF;

  INSERT INTO public.commission_rules (company_id, transaction_type, config, updated_by)
  VALUES
    (v_company_id, 'withdrawal', p_withdrawal, v_user_id),
    (v_company_id, 'deposit', p_deposit, v_user_id)
  ON CONFLICT (company_id, transaction_type) DO UPDATE
    SET config = EXCLUDED.config,
        is_active = TRUE,
        updated_by = EXCLUDED.updated_by,
        updated_at = now();

  DELETE FROM public.commission_rules
  WHERE company_id = v_company_id
    AND transaction_type = 'transfer';

  INSERT INTO public.audit_logs (
    company_id, actor_id, action, entity_type, metadata
  ) VALUES (
    v_company_id, v_user_id, 'UPDATE_COMMISSION_RULES',
    'commission_rules',
    jsonb_build_object('transaction_types', ARRAY['withdrawal', 'deposit'])
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_commission_rules(JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_commission_rules(JSONB, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.calculate_commission(
  p_company_id UUID,
  p_transaction_type transaction_type,
  p_amount NUMERIC(14,2)
)
RETURNS NUMERIC(14,2)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cfg JSONB;
  v_below_threshold NUMERIC(14,2) := 1000.00;
  v_below_fee NUMERIC(14,2) := 5.00;
  v_step_amount NUMERIC(14,2) := 1000.00;
  v_step_fee NUMERIC(14,2) := 10.00;
  v_free_above NUMERIC(14,2) := 500.00;
  v_fee_at_or_below NUMERIC(14,2) := 5.00;
BEGIN
  IF p_transaction_type NOT IN ('withdrawal', 'deposit') THEN
    RAISE EXCEPTION 'Transfer transactions are no longer supported';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN 0.00;
  END IF;

  SELECT config INTO v_cfg
  FROM public.commission_rules
  WHERE company_id = p_company_id
    AND transaction_type = p_transaction_type
    AND is_active = TRUE
  LIMIT 1;

  IF p_transaction_type = 'withdrawal' THEN
    IF v_cfg IS NOT NULL THEN
      v_below_threshold := COALESCE((v_cfg->>'belowThresholdAmount')::NUMERIC, 1000);
      v_below_fee := COALESCE((v_cfg->>'belowThresholdFee')::NUMERIC, 5);
      v_step_amount := GREATEST(1, COALESCE((v_cfg->>'stepAmount')::NUMERIC, 1000));
      v_step_fee := COALESCE((v_cfg->>'stepFee')::NUMERIC, 10);
    END IF;
    IF p_amount < v_below_threshold THEN
      RETURN ROUND(v_below_fee, 2);
    END IF;
    RETURN ROUND(CEIL(p_amount / v_step_amount) * v_step_fee, 2);
  END IF;

  IF v_cfg IS NOT NULL THEN
    v_free_above := COALESCE((v_cfg->>'freeAboveAmount')::NUMERIC, 500);
    v_fee_at_or_below := COALESCE((v_cfg->>'feeAtOrBelow')::NUMERIC, 5);
  END IF;
  IF p_amount > v_free_above THEN
    RETURN 0.00;
  END IF;
  RETURN ROUND(v_fee_at_or_below, 2);
END;
$$;
