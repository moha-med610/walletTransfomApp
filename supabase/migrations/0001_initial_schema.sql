-- =============================================================================
-- Tahweel Pay — Money Transfer Management System
-- Migration 0001: Initial PostgreSQL Schema
-- Standards:
--   - UUID primary keys (gen_random_uuid())
--   - NUMERIC(14,2) for all monetary amounts (NO floating-point types)
--   - TIMESTAMPTZ stored in UTC (displayed in Africa/Cairo on client)
--   - company_id isolation on every company-owned record
--   - Soft archival (is_active / status = 'cancelled'), never silent deletes
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
CREATE TYPE account_type AS ENUM ('company', 'individual');
CREATE TYPE role_code AS ENUM ('owner', 'admin', 'employee');
CREATE TYPE service_type AS ENUM ('wallet', 'instapay');
CREATE TYPE transaction_type AS ENUM ('transfer', 'withdrawal', 'deposit');
CREATE TYPE transaction_status AS ENUM (
  'received_cash',
  'not_received_cash',
  'completed',
  'cancelled'
);
CREATE TYPE session_status AS ENUM ('open', 'closed');
CREATE TYPE ledger_entry_type AS ENUM (
  'opening_balance',
  'closing_balance',
  'transfer',
  'withdrawal',
  'deposit',
  'commission',
  'reversal',
  'adjustment'
);
CREATE TYPE ledger_account_type AS ENUM (
  'wallet',
  'instapay',
  'cash_drawer',
  'commission_revenue'
);
CREATE TYPE ledger_direction AS ENUM ('debit', 'credit');
CREATE TYPE notification_type AS ENUM ('info', 'warning', 'success');

-- -----------------------------------------------------------------------------
-- Identity & Multi-Tenancy
-- -----------------------------------------------------------------------------
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT NOT NULL UNIQUE,
  avatar_url TEXT,
  preferred_language TEXT NOT NULL DEFAULT 'ar' CHECK (preferred_language IN ('ar', 'en')),
  preferred_theme TEXT NOT NULL DEFAULT 'system' CHECK (preferred_theme IN ('light', 'dark', 'system')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  account_type account_type NOT NULL DEFAULT 'company',
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  address TEXT,
  cash_drawer_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (cash_drawer_balance >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code role_code NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL
);

CREATE TABLE public.permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  description_en TEXT NOT NULL,
  description_ar TEXT NOT NULL
);

CREATE TABLE public.role_permissions (
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE public.company_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, user_id)
);

CREATE INDEX idx_company_members_user ON public.company_members(user_id);
CREATE INDEX idx_company_members_company ON public.company_members(company_id);

CREATE TABLE public.member_permissions (
  company_member_id UUID NOT NULL REFERENCES public.company_members(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  granted BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (company_member_id, permission_id)
);

-- -----------------------------------------------------------------------------
-- Financial Accounts: Wallets & InstaPay
-- -----------------------------------------------------------------------------
CREATE TABLE public.wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('Vodafone Cash', 'Orange Cash', 'Etisalat Cash', 'WE Pay', 'Other')),
  phone_number TEXT NOT NULL,
  opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (opening_balance >= 0),
  current_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (current_balance >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_wallets_company ON public.wallets(company_id);

CREATE TABLE public.instapay_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  ipa_address TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (opening_balance >= 0),
  current_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (current_balance >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_instapay_company ON public.instapay_accounts(company_id);

-- -----------------------------------------------------------------------------
-- Daily Financial Sessions
-- -----------------------------------------------------------------------------
CREATE TABLE public.financial_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  session_date DATE NOT NULL,
  status session_status NOT NULL DEFAULT 'open',
  opening_cash_drawer NUMERIC(14,2) NOT NULL CHECK (opening_cash_drawer >= 0),
  closing_cash_drawer NUMERIC(14,2),
  cash_reconciliation_adjustment NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  cash_adjustment_reason TEXT,
  opened_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_by UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  closed_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enforce at most ONE open financial session per company at a time
CREATE UNIQUE INDEX idx_one_open_session_per_company
  ON public.financial_sessions(company_id)
  WHERE status = 'open';

CREATE INDEX idx_financial_sessions_company_date
  ON public.financial_sessions(company_id, session_date DESC);

CREATE TABLE public.session_opening_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES public.financial_sessions(id) ON DELETE CASCADE,
  account_type ledger_account_type NOT NULL CHECK (account_type IN ('wallet', 'instapay', 'cash_drawer')),
  account_id UUID,
  opening_balance NUMERIC(14,2) NOT NULL CHECK (opening_balance >= 0),
  closing_balance NUMERIC(14,2),
  reconciliation_adjustment NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  adjustment_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_session_balances_session ON public.session_opening_balances(session_id);

-- -----------------------------------------------------------------------------
-- Commission Rules
-- -----------------------------------------------------------------------------
CREATE TABLE public.commission_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  transaction_type transaction_type NOT NULL,
  config JSONB NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, transaction_type)
);

-- -----------------------------------------------------------------------------
-- Transactions & Audit History
-- -----------------------------------------------------------------------------
CREATE TABLE public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES public.financial_sessions(id) ON DELETE RESTRICT,
  received_session_id UUID REFERENCES public.financial_sessions(id) ON DELETE RESTRICT,
  service_type service_type NOT NULL,
  transaction_type transaction_type NOT NULL,
  wallet_id UUID REFERENCES public.wallets(id) ON DELETE RESTRICT,
  instapay_account_id UUID REFERENCES public.instapay_accounts(id) ON DELETE RESTRICT,
  customer_name TEXT NULL,
  customer_phone TEXT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  calculated_commission NUMERIC(14,2) NOT NULL CHECK (calculated_commission >= 0),
  commission NUMERIC(14,2) NOT NULL CHECK (commission >= 0),
  commission_overridden BOOLEAN NOT NULL DEFAULT FALSE,
  commission_override_reason TEXT NULL,
  status transaction_status NOT NULL,
  original_transaction_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_at TIMESTAMPTZ NULL,
  notes TEXT NULL,
  idempotency_key TEXT UNIQUE,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Exactly one account reference matching service_type
  CONSTRAINT chk_tx_account_matches_service CHECK (
    (service_type = 'wallet' AND wallet_id IS NOT NULL AND instapay_account_id IS NULL)
    OR (service_type = 'instapay' AND instapay_account_id IS NOT NULL AND wallet_id IS NULL)
  ),

  -- Customer name & phone REQUIRED ONLY for Transfer; OPTIONAL (NULL allowed) for Withdrawal & Deposit
  CONSTRAINT chk_transfer_requires_customer CHECK (
    transaction_type <> 'transfer'
    OR (
      customer_name IS NOT NULL AND length(trim(customer_name)) >= 2
      AND customer_phone IS NOT NULL AND length(trim(customer_phone)) >= 10
    )
  ),

  -- Commission override requires an audit reason
  CONSTRAINT chk_commission_override_reason CHECK (
    commission_overridden = FALSE
    OR (commission_override_reason IS NOT NULL AND length(trim(commission_override_reason)) >= 2)
  )
);

CREATE INDEX idx_tx_company_created ON public.transactions(company_id, original_transaction_date DESC);
CREATE INDEX idx_tx_company_session ON public.transactions(company_id, session_id);
CREATE INDEX idx_tx_company_received_session ON public.transactions(company_id, received_session_id);
CREATE INDEX idx_tx_pending ON public.transactions(company_id, status) WHERE status = 'not_received_cash';

CREATE TABLE public.transaction_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  old_status transaction_status,
  new_status transaction_status NOT NULL,
  changed_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tx_status_history_tx ON public.transaction_status_history(transaction_id);

CREATE TABLE public.transaction_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  field_changed TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  reason TEXT NOT NULL,
  adjusted_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  adjusted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tx_adjustments_tx ON public.transaction_adjustments(transaction_id);

-- -----------------------------------------------------------------------------
-- Immutable Append-Only Financial Ledger
-- -----------------------------------------------------------------------------
CREATE TABLE public.financial_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  session_id UUID REFERENCES public.financial_sessions(id) ON DELETE RESTRICT,
  transaction_id UUID REFERENCES public.transactions(id) ON DELETE RESTRICT,
  entry_type ledger_entry_type NOT NULL,
  account_type ledger_account_type NOT NULL,
  account_id UUID,
  direction ledger_direction NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  balance_after NUMERIC(14,2),
  description TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ledger_company_created ON public.financial_ledger(company_id, created_at DESC);
CREATE INDEX idx_ledger_session ON public.financial_ledger(session_id);
CREATE INDEX idx_ledger_tx ON public.financial_ledger(transaction_id);

-- -----------------------------------------------------------------------------
-- Audit Logs & Notifications
-- -----------------------------------------------------------------------------
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_company_created ON public.audit_logs(company_id, created_at DESC);

CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  title_ar TEXT NOT NULL,
  title_en TEXT NOT NULL,
  body_ar TEXT NOT NULL,
  body_en TEXT NOT NULL,
  type notification_type NOT NULL DEFAULT 'info',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_user ON public.notifications(company_id, user_id, is_read);

-- -----------------------------------------------------------------------------
-- Seed Core Roles & Permissions
-- -----------------------------------------------------------------------------
INSERT INTO public.roles (code, name_en, name_ar) VALUES
  ('owner', 'Company Owner', 'مالك الشركة'),
  ('admin', 'Administrator', 'مدير'),
  ('employee', 'Employee', 'موظف')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.permissions (code, description_en, description_ar) VALUES
  ('manage_employees', 'Manage Employees', 'إدارة الموظفين'),
  ('manage_wallets', 'Manage Wallets & InstaPay', 'إدارة المحافظ وإنستاباي'),
  ('manage_commissions', 'Manage Commission Rules', 'إدارة قواعد العمولة'),
  ('create_transactions', 'Create Transactions', 'إنشاء العمليات'),
  ('edit_transactions', 'Edit Transactions', 'تعديل العمليات'),
  ('cancel_transactions', 'Cancel Transactions', 'إلغاء العمليات'),
  ('override_commission', 'Override Commissions', 'تعديل العمولة يدوياً'),
  ('manage_sessions', 'Open / Close Financial Day', 'فتح وإغلاق اليوم المالي'),
  ('view_reports', 'View Reports', 'عرض التقارير'),
  ('view_balances', 'View Financial Balances', 'عرض الأرصدة المالية')
ON CONFLICT (code) DO NOTHING;

-- Assign default permissions to roles
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE r.code = 'owner'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'manage_wallets', 'create_transactions', 'edit_transactions',
  'override_commission', 'manage_sessions', 'view_reports', 'view_balances'
)
WHERE r.code = 'admin'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r
JOIN public.permissions p ON p.code IN ('create_transactions', 'view_balances')
WHERE r.code = 'employee'
ON CONFLICT DO NOTHING;
