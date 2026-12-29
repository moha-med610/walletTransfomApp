# Database Schema Blueprint (Supabase / PostgreSQL)

> **Status:** Blueprint prepared during Phase 0.  
> Actual SQL migrations, RLS policies, and PostgreSQL RPC functions will be finalized and deployed in **Phase 2 & Phase 3** after Phase 1 UI/UX review.

---

## 1. Core Database Standards
- **Primary Keys:** `UUID` (`gen_random_uuid()`) on every table.
- **Multi-Tenant Key:** `company_id UUID NOT NULL REFERENCES companies(id)` on every company-owned record.
- **Money Type:** `NUMERIC(14, 2)` exclusively. Zero `FLOAT` / `DOUBLE PRECISION`.
- **Timestamps:** `TIMESTAMPTZ` stored in UTC, formatted to `Africa/Cairo` in the client.
- **Soft Deletion / Archival:** Financial accounts (`wallets`, `instapay_accounts`) and `transactions` are never hard-deleted. Use `is_active` / `status = 'cancelled'` with full reversal ledger entries.

---

## 2. Planned Tables

### Identity & Multi-Tenancy
1. `profiles` — `id (FK auth.users)`, `full_name`, `phone`, `email`, `avatar_url`, `preferred_language`, `preferred_theme`, `created_at`, `updated_at`.
2. `companies` — `id`, `name`, `account_type ('company' | 'individual')`, `owner_id`, `phone`, `email`, `address`, `is_active`, `created_at`.
3. `roles` — `id`, `code ('owner' | 'admin' | 'employee')`, `name_en`, `name_ar`.
4. `permissions` — `id`, `code`, `description_en`, `description_ar`.
5. `role_permissions` — `role_id`, `permission_id`.
6. `company_members` — `id`, `company_id`, `user_id`, `role_id`, `is_active`, `created_at`.
7. `member_permissions` — `company_member_id`, `permission_id`, `granted (BOOLEAN)`.

### Financial Accounts
8. `wallets` — `id`, `company_id`, `name`, `provider` (Vodafone Cash, Orange Cash, Etisalat Cash, WE Pay, etc.), `phone_number`, `opening_balance NUMERIC(14,2)`, `current_balance NUMERIC(14,2)`, `is_active`, `created_at`, `updated_at`.
9. `instapay_accounts` — `id`, `company_id`, `name`, `ipa_address`, `phone_number`, `bank_name`, `opening_balance NUMERIC(14,2)`, `current_balance NUMERIC(14,2)`, `is_active`, `created_at`, `updated_at`.

### Daily Financial Sessions
10. `financial_sessions` — `id`, `company_id`, `session_date DATE`, `status ('open' | 'closed')`, `opening_cash_drawer NUMERIC(14,2)`, `closing_cash_drawer NUMERIC(14,2)`, `opened_by`, `opened_at`, `closed_by`, `closed_at`, `notes`.
11. `session_opening_balances` — `id`, `company_id`, `session_id`, `account_type ('wallet' | 'instapay' | 'cash_drawer')`, `account_id NULLABLE`, `opening_balance NUMERIC(14,2)`, `closing_balance NUMERIC(14,2)`, `reconciliation_adjustment NUMERIC(14,2)`, `adjustment_reason`.

### Transactions & Immutable Ledger
12. `transactions` — `id`, `company_id`, `session_id`, `received_session_id NULLABLE`, `service_type ('wallet' | 'instapay')`, `transaction_type ('transfer' | 'withdrawal' | 'deposit')`, `wallet_id NULLABLE`, `instapay_account_id NULLABLE`, `customer_name TEXT NULL`, `customer_phone TEXT NULL`, `amount NUMERIC(14,2)`, `calculated_commission NUMERIC(14,2)`, `commission NUMERIC(14,2)`, `commission_overridden BOOLEAN`, `commission_override_reason TEXT NULL`, `status ('received_cash' | 'not_received_cash' | 'completed' | 'cancelled')`, `original_transaction_date TIMESTAMPTZ`, `received_at TIMESTAMPTZ NULL`, `notes TEXT NULL`, `idempotency_key TEXT UNIQUE`, `created_by`, `created_at`, `updated_at`.
    - **DB Constraint:**
      ```sql
      CHECK (
        transaction_type <> 'transfer'
        OR (customer_name IS NOT NULL AND length(trim(customer_name)) > 0
            AND customer_phone IS NOT NULL AND length(trim(customer_phone)) > 0)
      )
      ```
    - Withdrawal & Deposit allow `NULL` for `customer_name` and `customer_phone`.
13. `transaction_status_history` — `id`, `company_id`, `transaction_id`, `old_status`, `new_status`, `changed_by`, `reason`, `changed_at`.
14. `financial_ledger` — **Immutable append-only ledger**: `id`, `company_id`, `session_id`, `transaction_id NULLABLE`, `entry_type ('opening_balance' | 'closing_balance' | 'transfer' | 'withdrawal' | 'deposit' | 'commission' | 'reversal' | 'adjustment')`, `account_type ('wallet' | 'instapay' | 'cash_drawer' | 'commission_revenue')`, `account_id NULLABLE`, `direction ('debit' | 'credit')`, `amount NUMERIC(14,2)`, `balance_after NUMERIC(14,2)`, `description`, `created_by`, `created_at`.
15. `transaction_adjustments` — `id`, `company_id`, `transaction_id`, `field_changed`, `old_value`, `new_value`, `reason`, `adjusted_by`, `adjusted_at`.

### Rules, Audit & Notifications
16. `commission_rules` — `id`, `company_id`, `service_type`, `transaction_type`, `config JSONB` (e.g., withdrawal base threshold 1000, below fee 5, step fee 10; deposit free threshold 500, fee 5), `is_active`, `updated_by`, `updated_at`.
17. `audit_logs` — `id`, `company_id`, `actor_id`, `action`, `entity_type`, `entity_id`, `metadata JSONB`, `created_at`.
18. `notifications` — `id`, `company_id`, `user_id`, `title`, `body`, `type`, `is_read`, `created_at`.

---

## 3. Security & RLS Architecture (Phase 2/3)
- Enable RLS on **every** table.
- Helper function `public.current_user_company_id()` derives `company_id` from `auth.uid()` via `company_members` — **never trusts `company_id` from client payload**.
- Helper function `public.has_permission(perm_code TEXT)` checks role permissions + member overrides.
- All balance updates and ledger inserts run exclusively inside `SECURITY DEFINER` PostgreSQL RPC functions wrapped in atomic database transactions with row-level locks (`SELECT ... FOR UPDATE`).
- Never expose `service_role` key to the mobile app.
