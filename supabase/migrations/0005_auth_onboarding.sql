-- =============================================================================
-- Tahweel Pay — Money Transfer Management System
-- Migration 0005: Atomic Auth Onboarding (Profile + Company / Individual)
-- =============================================================================

-- Automatically create a profile row when a new auth.users record is created
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, phone, email)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'phone',
    NEW.email
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Atomic Company or Individual Workspace Registration RPC
CREATE OR REPLACE FUNCTION public.bootstrap_workspace(
  p_account_type account_type,
  p_company_name TEXT,
  p_owner_name TEXT,
  p_phone TEXT,
  p_email TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_company_id UUID;
  v_owner_role_id UUID;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Prevent creating duplicate workspaces for the same user on retry
  SELECT company_id INTO v_company_id
  FROM public.company_members
  WHERE user_id = v_user_id
  LIMIT 1;

  IF v_company_id IS NOT NULL THEN
    RETURN v_company_id;
  END IF;

  SELECT id INTO v_owner_role_id FROM public.roles WHERE code = 'owner' LIMIT 1;

  INSERT INTO public.profiles (id, full_name, phone, email)
  VALUES (v_user_id, p_owner_name, p_phone, p_email)
  ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      phone = EXCLUDED.phone,
      updated_at = now();

  INSERT INTO public.companies (name, account_type, owner_id, phone, email)
  VALUES (p_company_name, p_account_type, v_user_id, p_phone, p_email)
  RETURNING id INTO v_company_id;

  INSERT INTO public.company_members (company_id, user_id, role_id, is_active)
  VALUES (v_company_id, v_user_id, v_owner_role_id, TRUE);

  -- Seed default commission rules for the new company
  INSERT INTO public.commission_rules (company_id, transaction_type, config, updated_by) VALUES
    (v_company_id, 'withdrawal', '{"belowThresholdAmount": 1000, "belowThresholdFee": 5, "stepAmount": 1000, "stepFee": 10}'::jsonb, v_user_id),
    (v_company_id, 'deposit', '{"freeAboveAmount": 500, "feeAtOrBelow": 5}'::jsonb, v_user_id),
    (v_company_id, 'transfer', '{"defaultFlatFee": 0}'::jsonb, v_user_id)
  ON CONFLICT (company_id, transaction_type) DO NOTHING;

  INSERT INTO public.audit_logs (company_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_company_id, v_user_id, 'BOOTSTRAP_WORKSPACE', 'company', v_company_id,
    jsonb_build_object('account_type', p_account_type, 'company_name', p_company_name));

  RETURN v_company_id;
END;
$$;
