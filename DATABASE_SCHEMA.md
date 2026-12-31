# Database Schema Blueprint (Supabase / PostgreSQL)

> **Status:** Blueprint prepared during Phase 0.  
> Actual SQL migrations, RLS policies, and PostgreSQL RPC functions will be finalized and deployed in **Phase 2 & Phase 3** after Phase 1 UI/UX review.

---

## 1. Core Database Standards
- **Primary Keys:** `UUID` (`gen_random_uuid()`) on every table.
- **Multi-Tenant Key:** `company_id UUID NOT NULL REFERENCES companies(id)` on every company-owned record.
- **Money Type:** `NUMERIC(14, 2)` exclusively. Zero `FLOAT` / `DOUBLE PRECISION`.
- **Timestamps:** `TIMESTAMPTZ` stored in UTC, formatted to `Africa/Cairo` in the client.
- **Retention:** Financial accounts (`wallets`, `instapay_accounts`) are never hard-deleted. Completed transactions may be hard-deleted only by the atomic close-day workflow after its complete PDF report is saved and verified; pending, unsettled, cancelled, and incomplete transactions remain. Ledger and settlement rows retain their transaction UUID as historical references.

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
8. `wallets` — `id`, `company_id`, `name`, `provider` (Vodafone Cash, Orange Cash, Etisalat Cash, WE Pay, etc.), `phone_number`, `opening_balance NUMERIC(14,2)`, `current_balance NUMERIC(14,2)` (gross balance), `is_active`, `created_at`, `updated_at`. Available wallet balance equals gross wallet balance.
9. `instapay_accounts` — `id`, `company_id`, `name`, `ipa_address`, `phone_number`, `bank_name`, `opening_balance NUMERIC(14,2)`, `current_balance NUMERIC(14,2)` (gross balance), `is_active`, `created_at`, `updated_at`. Available InstaPay balance equals gross balance.

### Daily Financial Sessions
10. `financial_sessions` — `id`, `company_id`, `session_date DATE`, `status ('open' | 'closed')`, `opening_cash_drawer NUMERIC(14,2)`, `closing_cash_drawer NUMERIC(14,2)`, `opened_by`, `opened_at`, `closed_by`, `closed_at`, `notes`, `transaction_report_summary JSONB` (saved per-session financial totals for reports after completed transaction cleanup).
11. `session_opening_balances` — `id`, `company_id`, `session_id`, `account_type ('wallet' | 'instapay' | 'cash_drawer')`, `account_id NULLABLE`, `opening_balance NUMERIC(14,2)`, `closing_balance NUMERIC(14,2)`, `reconciliation_adjustment NUMERIC(14,2)`, `adjustment_reason`.

### Transactions & Immutable Ledger
12. `transactions` — `id`, `company_id`, `session_id`, `received_session_id NULLABLE`, `service_type ('wallet' | 'instapay')`, `transaction_type ('withdrawal' | 'deposit')` for active records (historical Transfer rows are preserved but creation and settlement are rejected), `wallet_id NULLABLE`, `instapay_account_id NULLABLE`, `customer_name TEXT NULL`, `customer_phone TEXT NULL`, `amount NUMERIC(14,2)` (original amount), `settled_amount NUMERIC(14,2)` (cumulative partial settlements), `calculated_commission NUMERIC(14,2)`, `commission NUMERIC(14,2)`, `commission_overridden BOOLEAN`, `commission_override_reason TEXT NULL`, `status ('received_cash' | 'not_received_cash' | 'completed' | 'cancelled')`, `original_transaction_date TIMESTAMPTZ`, `received_at TIMESTAMPTZ NULL`, `settled_at TIMESTAMPTZ NULL`, `settled_by UUID NULL`, `notes TEXT NULL`, `idempotency_key TEXT UNIQUE`, `created_by`, `created_at`, `updated_at`.
    - Active database RPCs reject `transfer`.
    - Withdrawal & Deposit allow `NULL` for `customer_name` and `customer_phone`, except `not_received_cash` requires a non-blank customer name in both the app and database.
    - Pending Withdrawal/Debt increases gross wallet or InstaPay balance; Pending Deposit/Credit decreases gross balance. Neither changes gross drawer cash until settlement.
    - Pending debt reserves the Drawer: `available drawer = gross drawer - sum(pending debt amount - settled amount)`. Wallet available always equals wallet gross.
    - Debt creation increases wallet gross and reserves drawer capacity without changing gross drawer cash. Debt settlement decreases gross drawer by each installment and releases only that installment's reservation.
    - Credit has no reservation. Collection increases gross drawer and wallet by the cash actually collected, each exactly once.
13. `transaction_status_history` — `id`, `company_id`, `transaction_id`, `old_status`, `new_status`, `changed_by`, `reason`, `changed_at`.
14. `financial_ledger` — **Immutable append-only ledger**: `id`, `company_id`, `session_id`, `transaction_id NULLABLE` (retained historical UUID; no transaction FK so transaction cleanup cannot erase ledger history), `entry_type ('opening_balance' | 'closing_balance' | 'transfer' | 'withdrawal' | 'deposit' | 'commission' | 'reversal' | 'adjustment')`, `account_type ('wallet' | 'instapay' | 'cash_drawer' | 'commission_revenue')`, `account_id NULLABLE`, `direction ('debit' | 'credit')`, `amount NUMERIC(14,2)`, `balance_after NUMERIC(14,2)`, `description`, `created_by`, `created_at`.
15. `transaction_adjustments` — `id`, `company_id`, `transaction_id`, `field_changed`, `old_value`, `new_value`, `reason`, `adjusted_by`, `adjusted_at`.
16. `transaction_settlements` — append-only settlement installments: `id`, `company_id`, `transaction_id` (retained historical UUID reference), `session_id`, `amount`, `idempotency_key`, `settled_by`, `settled_at`. Unique `(company_id, idempotency_key)` makes retries idempotent. Settlement rows are retained with ledger history when a completed transaction is removed.

### Rules, Audit & Notifications
17. `commission_rules` — `id`, `company_id`, `service_type`, `transaction_type`, `config JSONB` (e.g., withdrawal base threshold 1000, below fee 5, step fee 10; deposit free threshold 500, fee 5), `is_active`, `updated_by`, `updated_at`.
18. `audit_logs` — `id`, `company_id`, `actor_id`, `action`, `entity_type`, `entity_id`, `metadata JSONB`, `created_at`.
19. `notifications` — `id`, `company_id`, `user_id`, `title`, `body`, `type`, `is_read`, `created_at`.

Commission rule RPC updates accept numeric JSON patches and merge only submitted fields into the existing per-transaction configuration.

---

## 3. Security & RLS Architecture (Phase 2/3)
- Enable RLS on **every** table.
- Helper function `public.current_user_company_id()` derives `company_id` from `auth.uid()` via `company_members` — **never trusts `company_id` from client payload**.
- Helper function `public.has_permission(perm_code TEXT)` checks role permissions + member overrides.
- All balance updates and ledger inserts run exclusively inside `SECURITY DEFINER` PostgreSQL RPC functions wrapped in atomic database transactions with row-level locks (`SELECT ... FOR UPDATE`).
- Never expose `service_role` key to the mobile app.
