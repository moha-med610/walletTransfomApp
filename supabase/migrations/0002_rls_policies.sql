-- =============================================================================
-- Tahweel Pay — Money Transfer Management System
-- Migration 0002: Row Level Security (RLS) & Tenant Isolation
-- Security Principle:
--   NEVER trust company_id sent from the mobile client.
--   Derive company membership and permissions from auth.uid() ONLY.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Security Helper Functions
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_company_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT cm.company_id
  FROM public.company_members cm
  WHERE cm.user_id = auth.uid()
    AND cm.is_active = TRUE
  ORDER BY cm.created_at ASC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_permission(perm_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id UUID;
  v_role_id UUID;
  v_role_code role_code;
  v_override BOOLEAN;
  v_role_granted BOOLEAN;
BEGIN
  SELECT cm.id, cm.role_id, r.code
  INTO v_member_id, v_role_id, v_role_code
  FROM public.company_members cm
  JOIN public.roles r ON r.id = cm.role_id
  WHERE cm.user_id = auth.uid()
    AND cm.is_active = TRUE
  LIMIT 1;

  IF v_member_id IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Company Owner always has full access
  IF v_role_code = 'owner' THEN
    RETURN TRUE;
  END IF;

  -- Check explicit member-level override first
  SELECT mp.granted
  INTO v_override
  FROM public.member_permissions mp
  JOIN public.permissions p ON p.id = mp.permission_id
  WHERE mp.company_member_id = v_member_id
    AND p.code = perm_code;

  IF v_override IS NOT NULL THEN
    RETURN v_override;
  END IF;

  -- Fallback to role default permission
  SELECT EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE rp.role_id = v_role_id
      AND p.code = perm_code
  ) INTO v_role_granted;

  RETURN COALESCE(v_role_granted, FALSE);
END;
$$;

-- -----------------------------------------------------------------------------
-- Enable RLS on ALL tables
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instapay_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_opening_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- Policies
-- -----------------------------------------------------------------------------

-- Profiles: read own or same-company profiles; update own only
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT USING (
    id = auth.uid()
    OR id IN (
      SELECT cm.user_id FROM public.company_members cm
      WHERE cm.company_id = public.current_user_company_id()
    )
  );

CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Companies: isolated to member's company
CREATE POLICY companies_select ON public.companies
  FOR SELECT USING (id = public.current_user_company_id());

CREATE POLICY companies_update ON public.companies
  FOR UPDATE USING (
    id = public.current_user_company_id()
    AND (owner_id = auth.uid() OR public.has_permission('manage_employees'))
  )
  WITH CHECK (id = public.current_user_company_id());

-- Roles / Permissions catalogs: read-only for authenticated users
CREATE POLICY roles_read ON public.roles FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY permissions_read ON public.permissions FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY role_permissions_read ON public.role_permissions FOR SELECT USING (auth.uid() IS NOT NULL);

-- Company Members
CREATE POLICY company_members_select ON public.company_members
  FOR SELECT USING (company_id = public.current_user_company_id());

CREATE POLICY company_members_manage ON public.company_members
  FOR ALL USING (
    company_id = public.current_user_company_id()
    AND public.has_permission('manage_employees')
  )
  WITH CHECK (company_id = public.current_user_company_id());

CREATE POLICY member_permissions_select ON public.member_permissions
  FOR SELECT USING (
    company_member_id IN (
      SELECT id FROM public.company_members
      WHERE company_id = public.current_user_company_id()
    )
  );

CREATE POLICY member_permissions_manage ON public.member_permissions
  FOR ALL USING (
    public.has_permission('manage_employees')
    AND company_member_id IN (
      SELECT id FROM public.company_members
      WHERE company_id = public.current_user_company_id()
    )
  );

-- Wallets & InstaPay (balances mutated via RPC only; direct UPDATE restricted)
CREATE POLICY wallets_select ON public.wallets
  FOR SELECT USING (company_id = public.current_user_company_id());

CREATE POLICY wallets_insert ON public.wallets
  FOR INSERT WITH CHECK (
    company_id = public.current_user_company_id()
    AND public.has_permission('manage_wallets')
  );

CREATE POLICY wallets_update ON public.wallets
  FOR UPDATE USING (
    company_id = public.current_user_company_id()
    AND public.has_permission('manage_wallets')
  )
  WITH CHECK (company_id = public.current_user_company_id());

CREATE POLICY instapay_select ON public.instapay_accounts
  FOR SELECT USING (company_id = public.current_user_company_id());

CREATE POLICY instapay_insert ON public.instapay_accounts
  FOR INSERT WITH CHECK (
    company_id = public.current_user_company_id()
    AND public.has_permission('manage_wallets')
  );

CREATE POLICY instapay_update ON public.instapay_accounts
  FOR UPDATE USING (
    company_id = public.current_user_company_id()
    AND public.has_permission('manage_wallets')
  )
  WITH CHECK (company_id = public.current_user_company_id());

-- Financial Sessions (read by company; open/close via atomic RPC)
CREATE POLICY sessions_select ON public.financial_sessions
  FOR SELECT USING (company_id = public.current_user_company_id());

CREATE POLICY session_balances_select ON public.session_opening_balances
  FOR SELECT USING (company_id = public.current_user_company_id());

-- Commission Rules
CREATE POLICY commission_rules_select ON public.commission_rules
  FOR SELECT USING (company_id = public.current_user_company_id());

CREATE POLICY commission_rules_manage ON public.commission_rules
  FOR ALL USING (
    company_id = public.current_user_company_id()
    AND public.has_permission('manage_commissions')
  )
  WITH CHECK (company_id = public.current_user_company_id());

-- Transactions (read by company; writes MUST go through atomic RPC functions)
CREATE POLICY transactions_select ON public.transactions
  FOR SELECT USING (company_id = public.current_user_company_id());

CREATE POLICY tx_status_history_select ON public.transaction_status_history
  FOR SELECT USING (company_id = public.current_user_company_id());

CREATE POLICY tx_adjustments_select ON public.transaction_adjustments
  FOR SELECT USING (company_id = public.current_user_company_id());

-- Immutable Financial Ledger (read-only for authorized users; NO direct client writes)
CREATE POLICY ledger_select ON public.financial_ledger
  FOR SELECT USING (
    company_id = public.current_user_company_id()
    AND (public.has_permission('view_reports') OR public.has_permission('view_balances'))
  );

-- Audit Logs (read-only for managers/owners)
CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT USING (
    company_id = public.current_user_company_id()
    AND (public.has_permission('view_reports') OR public.has_permission('manage_employees'))
  );

-- Notifications
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT USING (
    company_id = public.current_user_company_id()
    AND (user_id IS NULL OR user_id = auth.uid())
  );

CREATE POLICY notifications_update ON public.notifications
  FOR UPDATE USING (
    company_id = public.current_user_company_id()
    AND (user_id IS NULL OR user_id = auth.uid())
  );
