-- Run against local Supabase. All fixture rows roll back.
DO $test$
DECLARE
  v_owner_id UUID := gen_random_uuid();
  v_editor_id UUID := gen_random_uuid();
  v_company_id UUID := gen_random_uuid();
  v_session_id UUID := gen_random_uuid();
  v_wallet_id UUID := gen_random_uuid();
  v_tx_id UUID := gen_random_uuid();
  v_owner_role_id UUID;
  v_admin_role_id UUID;
  v_editor_member_id UUID;
  v_commission NUMERIC(14,2);
  v_calculated_commission NUMERIC(14,2);
  v_overridden BOOLEAN;
  v_rejected BOOLEAN := FALSE;
BEGIN
  BEGIN
    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES
      (
        v_owner_id, 'authenticated', 'authenticated',
        'commission-owner-' || v_owner_id::TEXT || '@example.invalid',
        '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
        '{"full_name":"Commission owner"}'::JSONB, now(), now()
      ),
      (
        v_editor_id, 'authenticated', 'authenticated',
        'commission-editor-' || v_editor_id::TEXT || '@example.invalid',
        '', now(), '{"provider":"email","providers":["email"]}'::JSONB,
        '{"full_name":"Commission editor"}'::JSONB, now(), now()
      );

    SELECT id INTO v_owner_role_id FROM public.roles WHERE code = 'owner';
    SELECT id INTO v_admin_role_id FROM public.roles WHERE code = 'admin';
    INSERT INTO public.companies (
      id, name, owner_id, phone, email, cash_drawer_balance
    )
    VALUES (
      v_company_id, 'Commission edit test', v_owner_id, '01000000000',
      'commission-company-' || v_owner_id::TEXT || '@example.invalid', 1000
    );
    INSERT INTO public.company_members (company_id, user_id, role_id)
    VALUES (v_company_id, v_owner_id, v_owner_role_id);
    INSERT INTO public.company_members (company_id, user_id, role_id)
    VALUES (v_company_id, v_editor_id, v_admin_role_id)
    RETURNING id INTO v_editor_member_id;
    INSERT INTO public.member_permissions (company_member_id, permission_id, granted)
    SELECT
      v_editor_member_id,
      id,
      code = 'edit_transactions'
    FROM public.permissions
    WHERE code IN ('edit_transactions', 'override_commission');

    INSERT INTO public.financial_sessions (
      id, company_id, session_date, opening_cash_drawer, opened_by
    ) VALUES (
      v_session_id, v_company_id, CURRENT_DATE, 1000, v_owner_id
    );
    INSERT INTO public.wallets (
      id, company_id, name, provider, phone_number, opening_balance, current_balance
    ) VALUES (
      v_wallet_id, v_company_id, 'Commission test wallet', 'Other',
      '01000000000', 500, 500
    );
    PERFORM set_config('request.jwt.claim.sub', v_owner_id::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_owner_id::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );
    v_tx_id := public.create_transaction_atomic(
      'wallet', 'withdrawal', v_wallet_id, 'Customer', '01012345678',
      50, 'not_received_cash', NULL, NULL, NULL, NULL
    );
    PERFORM public.edit_pending_transaction_with_commission(
      v_tx_id, v_wallet_id, 'Customer', '01012345678', 80, 'updated note',
      'Authorized commission correction', 8
    );

    SELECT commission, calculated_commission, commission_overridden
    INTO v_commission, v_calculated_commission, v_overridden
    FROM public.transactions WHERE id = v_tx_id;
    IF v_commission <> 8 OR v_calculated_commission <> 5 OR NOT v_overridden
       OR (SELECT current_balance FROM public.wallets WHERE id = v_wallet_id) <> 580
       OR (SELECT commission_override_reason FROM public.transactions WHERE id = v_tx_id)
            <> 'Authorized commission correction'
       OR NOT EXISTS (
         SELECT 1 FROM public.transaction_adjustments
         WHERE transaction_id = v_tx_id
           AND field_changed = 'commission'
           AND old_value = '5.00'
           AND new_value = '8.00'
           AND adjusted_by = v_owner_id
       )
       OR NOT EXISTS (
         SELECT 1 FROM public.audit_logs
         WHERE entity_id = v_tx_id
           AND action = 'EDIT_PENDING_TRANSACTION'
           AND (metadata->>'new_commission')::NUMERIC = 8
       ) THEN
      RAISE EXCEPTION 'Commission override was not persisted and audited correctly';
    END IF;

    PERFORM public.edit_pending_transaction_with_commission(
      v_tx_id, v_wallet_id, 'Customer', '01012345678', 80, 'updated note',
      'Restore automatic commission', NULL
    );
    SELECT commission, calculated_commission, commission_overridden
    INTO v_commission, v_calculated_commission, v_overridden
    FROM public.transactions WHERE id = v_tx_id;
    IF v_commission <> 5 OR v_calculated_commission <> 5 OR v_overridden
       OR (SELECT commission_override_reason FROM public.transactions WHERE id = v_tx_id)
            IS NOT NULL
       OR NOT EXISTS (
         SELECT 1 FROM public.transaction_adjustments
         WHERE transaction_id = v_tx_id
           AND field_changed = 'commission'
           AND old_value = '8.00'
           AND new_value = '5.00'
           AND adjusted_by = v_owner_id
       ) THEN
      RAISE EXCEPTION 'Automatic commission could not replace the previous override';
    END IF;

    PERFORM public.edit_pending_transaction(
      p_transaction_id => v_tx_id,
      p_account_id => v_wallet_id,
      p_reason => 'Legacy RPC compatibility'
    );
    IF (SELECT notes FROM public.transactions WHERE id = v_tx_id) IS NOT NULL THEN
      RAISE EXCEPTION 'Legacy edit RPC wrapper did not preserve its previous behavior';
    END IF;

    PERFORM set_config('request.jwt.claim.sub', v_editor_id::TEXT, TRUE);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_editor_id::TEXT, 'role', 'authenticated')::TEXT,
      TRUE
    );
    BEGIN
      PERFORM public.edit_pending_transaction_with_commission(
        v_tx_id, v_wallet_id, 'Customer', '01012345678', 80, 'updated note',
        'Unauthorized commission correction', 9
      );
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'Unauthorized to override commission' THEN
        v_rejected := TRUE;
      ELSE
        RAISE;
      END IF;
    END;

    IF NOT v_rejected
       OR (SELECT commission FROM public.transactions WHERE id = v_tx_id) <> 5
       OR (SELECT COUNT(*) FROM public.transaction_adjustments
           WHERE transaction_id = v_tx_id AND field_changed = 'commission') <> 2 THEN
      RAISE EXCEPTION 'Unauthorized commission override was not rejected atomically';
    END IF;

    RAISE EXCEPTION 'ROLLBACK_COMMISSION_EDIT_FIXTURE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_COMMISSION_EDIT_FIXTURE' THEN
      RAISE;
    END IF;
  END;

  RAISE NOTICE 'PASS: commission override, automatic commission reset, authorization, and audit';
END;
$test$;
