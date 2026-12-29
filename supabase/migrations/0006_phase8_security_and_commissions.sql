-- =============================================================================
-- Tahweel Pay — Migration 0006: Phase 8 Workspace Writes & Authorization Guards
-- =============================================================================

-- Account metadata is editable by authorized members; balances are only changed
-- by the session and transaction SECURITY DEFINER RPCs.
REVOKE INSERT, UPDATE ON public.wallets FROM anon, authenticated;
GRANT INSERT (company_id, name, provider, phone_number)
  ON public.wallets TO authenticated;
GRANT UPDATE (name, provider, phone_number, is_active)
  ON public.wallets TO authenticated;

REVOKE INSERT, UPDATE ON public.instapay_accounts FROM anon, authenticated;
GRANT INSERT (company_id, name, ipa_address, phone_number, bank_name)
  ON public.instapay_accounts TO authenticated;
GRANT UPDATE (name, ipa_address, phone_number, bank_name, is_active)
  ON public.instapay_accounts TO authenticated;

-- Membership creation and permission/role changes are restricted to audited
-- SECURITY DEFINER RPCs. The client may only activate or deactivate a member.
REVOKE INSERT, UPDATE, DELETE ON public.company_members FROM anon, authenticated;
GRANT UPDATE (is_active) ON public.company_members TO authenticated;

-- A manager must not be able to create an owner membership, promote another
-- member to owner, remove the owner, or change their own membership/privileges.
DROP POLICY company_members_manage ON public.company_members;

CREATE POLICY company_members_update_managed ON public.company_members
  FOR UPDATE USING (
    company_id = public.current_user_company_id()
    AND public.has_permission('manage_employees')
    AND user_id <> auth.uid()
    AND role_id <> (SELECT id FROM public.roles WHERE code = 'owner')
  )
  WITH CHECK (
    company_id = public.current_user_company_id()
    AND public.has_permission('manage_employees')
    AND user_id <> auth.uid()
    AND role_id <> (SELECT id FROM public.roles WHERE code = 'owner')
  );

DROP POLICY member_permissions_manage ON public.member_permissions;
CREATE POLICY member_permissions_manage_others ON public.member_permissions
  FOR ALL USING (
    public.has_permission('manage_employees')
    AND company_member_id IN (
      SELECT id FROM public.company_members
      WHERE company_id = public.current_user_company_id()
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.company_members own_member
      WHERE own_member.id = company_member_id
        AND own_member.user_id = auth.uid()
    )
  )
  WITH CHECK (
    public.has_permission('manage_employees')
    AND company_member_id IN (
      SELECT id FROM public.company_members
      WHERE company_id = public.current_user_company_id()
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.company_members own_member
      WHERE own_member.id = company_member_id
        AND own_member.user_id = auth.uid()
    )
  );

-- Commission updates go through one validated RPC so a partial ruleset cannot
-- be saved and each change has an audit record.
REVOKE INSERT, UPDATE, DELETE ON public.commission_rules FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_commission_rules(
  p_withdrawal JSONB,
  p_deposit JSONB,
  p_transfer JSONB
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
     OR NOT (p_withdrawal ?& ARRAY[
       'belowThresholdAmount', 'belowThresholdFee', 'stepAmount', 'stepFee'
     ])
     OR (p_withdrawal->>'belowThresholdAmount')::NUMERIC <= 0
     OR (p_withdrawal->>'belowThresholdFee')::NUMERIC < 0
     OR (p_withdrawal->>'stepAmount')::NUMERIC <= 0
     OR (p_withdrawal->>'stepFee')::NUMERIC < 0 THEN
    RAISE EXCEPTION 'Invalid withdrawal commission configuration';
  END IF;

  IF jsonb_typeof(p_deposit) <> 'object'
     OR jsonb_object_length(p_deposit) <> 2
     OR NOT (p_deposit ?& ARRAY['freeAboveAmount', 'feeAtOrBelow'])
     OR (p_deposit->>'freeAboveAmount')::NUMERIC < 0
     OR (p_deposit->>'feeAtOrBelow')::NUMERIC < 0 THEN
    RAISE EXCEPTION 'Invalid deposit commission configuration';
  END IF;

  IF jsonb_typeof(p_transfer) <> 'object'
     OR jsonb_object_length(p_transfer) <> 1
     OR NOT (p_transfer ? 'defaultFlatFee')
     OR (p_transfer->>'defaultFlatFee')::NUMERIC < 0 THEN
    RAISE EXCEPTION 'Invalid transfer commission configuration';
  END IF;

  INSERT INTO public.commission_rules (company_id, transaction_type, config, updated_by)
  VALUES
    (v_company_id, 'withdrawal', p_withdrawal, v_user_id),
    (v_company_id, 'deposit', p_deposit, v_user_id),
    (v_company_id, 'transfer', p_transfer, v_user_id)
  ON CONFLICT (company_id, transaction_type) DO UPDATE
    SET config = EXCLUDED.config,
        is_active = TRUE,
        updated_by = EXCLUDED.updated_by,
        updated_at = now();

  INSERT INTO public.audit_logs (company_id, actor_id, action, entity_type, metadata)
  VALUES (
    v_company_id,
    v_user_id,
    'UPDATE_COMMISSION_RULES',
    'commission_rules',
    jsonb_build_object('transaction_types', ARRAY['withdrawal', 'deposit', 'transfer'])
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_commission_rules(JSONB, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_commission_rules(JSONB, JSONB, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.attach_invited_member(
  p_invited_user_id UUID,
  p_role_code TEXT,
  p_permissions JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_member_id UUID;
  v_role_id UUID;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('manage_employees') THEN
    RAISE EXCEPTION 'Unauthorized to manage employees';
  END IF;
  IF p_invited_user_id = auth.uid() OR p_role_code NOT IN ('admin', 'employee') THEN
    RAISE EXCEPTION 'Invalid invited member';
  END IF;
  IF jsonb_typeof(p_permissions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid permission list';
  END IF;
  IF jsonb_array_length(p_permissions) > (SELECT count(*) FROM public.permissions)
     OR jsonb_array_length(p_permissions) <> (
       SELECT count(DISTINCT requested.code)
       FROM jsonb_array_elements_text(p_permissions) AS requested(code)
     ) THEN
    RAISE EXCEPTION 'Permission list contains duplicates or exceeds the available permissions';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(p_permissions) requested(code)
    LEFT JOIN public.permissions p ON p.code = requested.code
    WHERE p.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Permission list contains an unknown permission';
  END IF;
  IF EXISTS (SELECT 1 FROM public.company_members WHERE user_id = p_invited_user_id) THEN
    RAISE EXCEPTION 'Invited account already belongs to a workspace';
  END IF;

  SELECT id INTO v_role_id FROM public.roles WHERE code = p_role_code::public.role_code;
  IF v_role_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM auth.users invited
    JOIN public.profiles profile ON profile.id = invited.id
    WHERE invited.id = p_invited_user_id
      AND invited.invited_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Invited auth account or role not found';
  END IF;

  INSERT INTO public.company_members (company_id, user_id, role_id, is_active)
  VALUES (v_company_id, p_invited_user_id, v_role_id, TRUE)
  RETURNING id INTO v_member_id;

  INSERT INTO public.member_permissions (company_member_id, permission_id, granted)
  SELECT
    v_member_id,
    p.id,
    p.code IN (SELECT jsonb_array_elements_text(p_permissions))
  FROM public.permissions p;

  INSERT INTO public.audit_logs (company_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_company_id,
    auth.uid(),
    'INVITE_MEMBER',
    'company_member',
    v_member_id,
    jsonb_build_object('role', p_role_code)
  );
  RETURN v_member_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_company_member(
  p_member_id UUID,
  p_full_name TEXT,
  p_phone TEXT,
  p_role_code TEXT,
  p_permissions JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id UUID := public.current_user_company_id();
  v_user_id UUID;
  v_role_id UUID;
BEGIN
  IF v_company_id IS NULL OR NOT public.has_permission('manage_employees') THEN
    RAISE EXCEPTION 'Unauthorized to manage employees';
  END IF;
  IF length(trim(COALESCE(p_full_name, ''))) < 2
     OR length(trim(COALESCE(p_full_name, ''))) > 120
     OR length(trim(COALESCE(p_phone, ''))) < 10
     OR trim(p_phone) !~ '^01[0125][0-9]{8}$'
     OR p_role_code NOT IN ('admin', 'employee')
     OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid member details';
  END IF;
  IF jsonb_array_length(p_permissions) > (SELECT count(*) FROM public.permissions)
     OR jsonb_array_length(p_permissions) <> (
       SELECT count(DISTINCT requested.code)
       FROM jsonb_array_elements_text(p_permissions) AS requested(code)
     ) THEN
    RAISE EXCEPTION 'Permission list contains duplicates or exceeds the available permissions';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(p_permissions) requested(code)
    LEFT JOIN public.permissions p ON p.code = requested.code
    WHERE p.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Permission list contains an unknown permission';
  END IF;

  SELECT cm.user_id INTO v_user_id
  FROM public.company_members cm
  JOIN public.roles r ON r.id = cm.role_id
  WHERE cm.id = p_member_id
    AND cm.company_id = v_company_id
    AND cm.user_id <> auth.uid()
    AND r.code <> 'owner'
  FOR UPDATE OF cm;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Member not found or cannot be changed';
  END IF;

  SELECT id INTO v_role_id FROM public.roles WHERE code = p_role_code::public.role_code;
  IF v_role_id IS NULL THEN
    RAISE EXCEPTION 'Member role not found';
  END IF;

  UPDATE public.profiles
  SET full_name = trim(p_full_name), phone = trim(p_phone), updated_at = now()
  WHERE id = v_user_id;
  UPDATE public.company_members
  SET role_id = v_role_id, updated_at = now()
  WHERE id = p_member_id;

  DELETE FROM public.member_permissions WHERE company_member_id = p_member_id;
  INSERT INTO public.member_permissions (company_member_id, permission_id, granted)
  SELECT
    p_member_id,
    p.id,
    p.code IN (SELECT jsonb_array_elements_text(p_permissions))
  FROM public.permissions p;

  INSERT INTO public.audit_logs (company_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_company_id,
    auth.uid(),
    'UPDATE_MEMBER',
    'company_member',
    p_member_id,
    jsonb_build_object('role', p_role_code, 'permission_count', jsonb_array_length(p_permissions))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.attach_invited_member(UUID, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.attach_invited_member(UUID, TEXT, JSONB) TO authenticated;
REVOKE ALL ON FUNCTION public.update_company_member(UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_company_member(UUID, TEXT, TEXT, TEXT, JSONB) TO authenticated;

DO $$
DECLARE
  v_table TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'companies',
      'company_members',
      'member_permissions',
      'wallets',
      'instapay_accounts',
      'financial_sessions',
      'session_opening_balances',
      'transactions',
      'transaction_status_history',
      'transaction_adjustments',
      'commission_rules',
      'notifications'
    ]
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END;
$$;
