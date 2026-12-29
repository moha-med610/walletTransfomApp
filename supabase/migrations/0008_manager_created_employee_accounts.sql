-- Allow the audited membership RPC to attach only Auth users provisioned by
-- the server-side employee-creation flow for the current company.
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
    RAISE EXCEPTION 'Invalid employee account';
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
    FROM jsonb_array_elements_text(p_permissions) AS requested(code)
    LEFT JOIN public.permissions p ON p.code = requested.code
    WHERE p.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Permission list contains an unknown permission';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.company_members WHERE user_id = p_invited_user_id
  ) THEN
    RAISE EXCEPTION 'Employee account already belongs to a workspace';
  END IF;

  SELECT id INTO v_role_id
  FROM public.roles
  WHERE code = p_role_code::public.role_code;

  IF v_role_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM auth.users invited
    JOIN public.profiles profile ON profile.id = invited.id
    WHERE invited.id = p_invited_user_id
      AND invited.email_confirmed_at IS NOT NULL
      AND invited.raw_app_meta_data->>'employee_invite_company_id' = v_company_id::TEXT
  ) THEN
    RAISE EXCEPTION 'Employee account was not provisioned for this workspace';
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
    'CREATE_MEMBER',
    'company_member',
    v_member_id,
    jsonb_build_object('role', p_role_code)
  );
  RETURN v_member_id;
END;
$$;
