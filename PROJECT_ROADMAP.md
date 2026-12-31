# Money Transfer Management System — Project Roadmap

> Production-grade mobile financial management application for money transfer shops in Egypt.
> Built with **React Native (Expo)**, **TypeScript**, **React Navigation**, **Reanimated**, **TanStack Query**, **Zustand**, **React Hook Form + Zod**, and **Supabase (PostgreSQL + Auth + RLS + Edge Functions)**.

---

## Development Principles
- Never move to the next phase while critical tasks in the current phase remain unfinished.
- No gradients anywhere in the UI (strict solid-color calm green design system).
- Financial logic is never trusted solely on the client (Phase 2+ enforces PostgreSQL/RLS validation).
- Complete UI/UX prototype with realistic mock data must be delivered and verified before backend integration begins.
- All monetary values use exact decimal arithmetic (`NUMERIC(14,2)` in PostgreSQL), never floating-point.
- Timezone standard: store in UTC, display in `Africa/Cairo`.

## Current Implementation Status

The initial UI prototype and Supabase client/migration code exist, but migrations and Edge Functions have not been deployed or verified against a Supabase project. Use [PROJECT_PROGRESS.md](./PROJECT_PROGRESS.md) for verified task completion.

| Phase | Current status |
|---|---|
| 1 — UI prototype | Prototype delivered; local seed data has since been removed |
| 2 — Database | Migration files written; not applied or tested |
| 3 — Supabase infrastructure | Client and onboarding code written; project setup remains unverified |
| 4 — Authentication | Integrated, with backend/session validation still required |
| 5–6 — Financial operations and sessions | RPC-backed client integration is present; database behavior remains unverified |
| 7 — Reports | CSV/PDF export implemented; ledger-backed report verification remains open |
| 8 — Full integration | In progress; transaction editing and cache/offline/pagination work remain |
| 9 — QA | Not complete; current automated coverage is limited to focused unit tests |
| 10 — Production | Not complete; deployment configuration and release validation remain |

---

## Phase 0 — Requirements Analysis & Planning
**Status:** Completed  
**Objectives:** Analyze all functional, financial, security, and UX requirements; establish architecture, design system, database blueprint, screen inventory, and navigation map.

### Deliverables
- [x] `PROJECT_ROADMAP.md`
- [x] `PROJECT_PROGRESS.md`
- [x] `PROJECT_ARCHITECTURE.md` (with screen inventory & navigation diagram)
- [x] `DESIGN_SYSTEM.md`
- [x] `DATABASE_SCHEMA.md` (initial blueprint for Phase 2 review)

---

## Phase 1 — Complete UI/UX Design (Mock Data Prototype)
**Status:** Prototype delivered; the mock seed dataset and mock financial-store writes have been retired.  
**Objectives:** Build the entire, fully navigable, responsive, bilingual (Arabic RTL / English LTR), dual-theme (Light / Dark / System) mobile application interface using realistic mock data. No Supabase or backend code yet.

### Tasks
- [ ] Initialize Expo + TypeScript project with compatible dependencies.
- [ ] Implement Design System tokens (colors, typography, spacing, radii, shadows, solid-only surfaces).
- [ ] Implement Theme Provider (Light / Dark / System) with persistence.
- [ ] Implement Localization Provider (Arabic RTL / English LTR) with persistence.
- [ ] Implement centralized commission engine (Withdrawal & Deposit formulas + override UI).
- [ ] Implement realistic mock state store (companies, users/roles, wallets, InstaPay, financial sessions, transactions, pending transfers, audit trail, notifications).
- [ ] Implement Auth Stack (Login, Individual Register, Company Register, Forgot Password, Password Recovery).
- [ ] Implement Adaptive Navigation Shell (Bottom Tabs + Quick Action FAB + Tablet/Wide layout + Nested Stacks + Role-based Reports tab visibility).
- [ ] Implement Home Dashboard (Greeting, Daily Net Commission, Cash Drawer & Wallet Totals, Incoming/Outgoing, Quick Actions, Horizontal Wallets, Latest 5 Transactions, Active Session Banner).
- [ ] Implement Transactions Module (History with Search/Filters/Pending Transfers tab, Transaction Details & Status History, Create Transaction with dynamic Zod validation & live fixed summary, Edit/Cancel audited modal, Pending-to-Received flow).
- [ ] Implement Wallets & InstaPay Module (List, Add/Edit, Activate/Deactivate, Details & History, Separate InstaPay tab).
- [ ] Implement Daily Financial Sessions Module (Open Financial Day with immutable opening snapshot, Active Session summary, Close Financial Day with reconciliation & carry-forward).
- [ ] Implement Reports & Analytics Module (Balances, Transaction Stats, Commission Breakdown, Date/Service/Type/Wallet filters, CSV/PDF export UI preview, Owner/Authorized Admin gate).
- [ ] Implement Employee Management Module (List, Add, Edit, Details, Granular Permissions Matrix, Secure Reset Password flow).
- [ ] Implement Settings & Profile Module (Personal Info, Company Info, Wallets/InstaPay shortcuts, Commission Rules Editor, Language, Theme, Notifications, Security, Role Switcher demo helper, Logout).
- [ ] Implement Reusable UI Kit (Buttons, Inputs, Cards, Badges, Bottom Sheets/Modals, Empty States, Loading Skeletons, Animated Balance Counter, Success Toast/Feedback, Responsive Grid).
- [ ] Verify TypeScript (`tsc --noEmit`), Expo bundling check, and review all screens across mobile & tablet breakpoints.

### Completion Criteria
- Every screen in the inventory exists and is reachable via navigation.
- Zero gradients anywhere.
- Full AR/EN switching & Light/Dark/System switching work cleanly.
- Transfer requires Customer Name & Phone; Withdrawal/Deposit keep them optional.
- Pending transfers carry across sessions and show clear separation of original date vs. receipt date.
- Documentation updated.

---

## Phase 2 — Database Architecture & Migrations
**Dependencies:** Phase 1 reviewed.  
**Tasks:** Finalize PostgreSQL schema, foreign keys, exact decimal columns, indexes, check constraints, enums, company isolation, RLS policies, ledger table design, financial session locking, commission rules schema, SQL migration scripts.

---

## Phase 3 — Supabase Infrastructure
**Dependencies:** Phase 2 completed.  
**Tasks:** Project setup, env vars, Auth config, apply migrations, deploy RLS policies, implement PostgreSQL RPC functions (`create_transaction_atomic`, `open_financial_session`, `close_financial_session`, `mark_transfer_received`, `cancel_transaction_atomic`, `override_commission`), triggers & audit logging, tenant isolation tests.

---

## Phase 4 — Authentication Integration
**Dependencies:** Phase 3 completed.  
**Tasks:** Connect Login, Individual/Company Registration, Forgot Password, Recovery, Employee invite/creation, session persistence (SecureStore), role/permission hydration, navigation guards.

---

## Phase 5 — Financial Operations Integration
**Dependencies:** Phase 4 completed.  
**Tasks:** Connect Wallets, InstaPay, Transactions CRUD, server-side commission engine, manual overrides with reason & audit, pending transfers across days, cancellation reversal, atomic ledger updates, idempotency keys.

---

## Phase 6 — Daily Financial Sessions Integration
**Dependencies:** Phase 5 completed.  
**Tasks:** Real Open/Close financial day flows, immutable opening balance snapshots, balance carry-forward, reconciliation adjustments, locked session enforcement, audited post-close adjustments.

---

## Phase 7 — Reports & Analytics Integration
**Dependencies:** Phase 6 completed.  
**Tasks:** Real ledger-backed daily/historical reports, wallet/InstaPay/drawer/commission breakdowns, date & entity filtering, real CSV export & PDF generation (`expo-print` / `expo-sharing`).

---

## Phase 8 — Full Application Integration
**Dependencies:** Phase 7 completed.  
**Tasks:** Replace all remaining mock data, TanStack Query caching & invalidation, Supabase Realtime subscriptions where useful, offline/network error states, optimistic guards where safe.

**Current blockers:** apply migration 0008 and deploy/validate the `create-employee` Edge Function on a non-production project; implement audited atomic transaction editing; finish cache/offline/pagination behavior and ledger-backed reports. Configure the Edge Function `ALLOWED_ORIGINS` secret for each web origin. Keep `SUPABASE_SERVICE_ROLE_KEY` server-side and out of all Expo `EXPO_PUBLIC_*` variables.

---

## Phase 9 — Testing & Quality Assurance
**Dependencies:** Phase 8 completed.  
**Tasks:** Full UI/RTL/Dark/Tablet QA, financial math & edge-case tests, concurrent & duplicate submission tests, RLS & tenant isolation penetration tests, performance profiling on large lists.

**Current status:** Not complete. Four focused unit tests pass; no database, RLS, concurrency, device, or navigation test project has been run.

---

## Phase 10 — Production Preparation
**Dependencies:** Phase 9 completed.  
**Tasks:** Remove dev mocks, security audit, EAS Android/iOS build profiles, environment management, production DB validation, deployment runbook.

**Current status:** Not complete. No production build profiles or deployment runbook have been validated.

### Critical Accounting Addendum — 2026-12-31
- Active transaction types are Withdrawal and Deposit only.
- Received Withdrawal updates completed outgoing and account/drawer balances.
- Pending Withdrawal is an outstanding Debt with no completed movement.
- Received Deposit updates completed incoming and account/drawer balances.
- Pending Deposit is an outstanding Credit / Agenda with no completed movement.
- Debt and Credit settlements are atomic, session-bound, duplicate-safe, audited, and ledger-backed.
