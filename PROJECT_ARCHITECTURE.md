# Project Architecture

## 1. Architectural Pattern
The application follows **Feature-Modular Clean Architecture** inside a React Native (Expo) + TypeScript codebase:

```text
src/
├── app/                  # Root providers, App shell, font loading
├── assets/               # App icons/splash
├── components/           # Shared design system UI primitives
│   ├── ui/               # Button, Card, Text, Input, Badge, Chip, Divider, Toggle
│   ├── feedback/         # Skeleton, EmptyState, Toast, ConfirmModal, SuccessBanner
│   └── layout/           # Screen, AdaptiveGrid, ResponsiveContainer, SectionHeader
├── constants/            # Commission defaults, currency, timezone (Africa/Cairo)
├── domain/               # Pure business types, commission calculator, formatters, Zod schemas
├── i18n/                 # Arabic (RTL) & English (LTR) dictionaries + reactive hook
├── mock/                 # Realistic Egyptian fintech seed data (Phase 1 only)
├── navigation/           # RootNavigator, AuthStack, MainTabs, Nested Stacks, TabBar
├── screens/              # Feature-grouped screens
│   ├── auth/
│   ├── home/
│   ├── transactions/
│   ├── wallets/
│   ├── sessions/
│   ├── reports/
│   ├── employees/
│   └── settings/
├── store/                # Zustand stores (app settings, auth/session mock, financial mock)
├── theme/                # Colors, typography, spacing, radii, light/dark theme objects
└── utils/                # Responsive helpers, date/time (Africa/Cairo), currency format
```

## 2. Technical Decisions
1. **No Gradients:** Enforced at the design token level. Every surface uses solid hex colors from `src/theme/colors.ts`.
2. **Instant Reactive RTL/LTR:** In addition to native `I18nManager` configuration, a custom `useDirection()` hook drives `flexDirection`, `textAlign`, icon flipping, and margin/padding start/end consistently so Arabic/English switching reflects immediately on both mobile and web/tablet.
3. **Exact Financial Arithmetic:** All monetary helpers round/operate on integer piasters (×100) internally or safe 2-decimal precision before display in EGP, mirroring PostgreSQL `NUMERIC(14,2)`.
4. **Centralized Commission Engine:** `src/domain/commission.ts` holds the configurable rules:
   - **Withdrawal:** `< 1,000 EGP` → `5 EGP`; `≥ 1,000 EGP` → `ceil(amount / 1,000) × 10 EGP`.
   - **Deposit:** `≤ 500 EGP` → `5 EGP`; `> 500 EGP` → `0 EGP` (Free).
   - **Transfer:** Configurable (default `0 EGP` or flat/tier rule editable by authorized admin).
5. **Conditional Customer Validation (Zod):**
   - `transfer`: `customerName` REQUIRED, `customerPhone` REQUIRED.
   - `withdrawal`: `customerName` OPTIONAL (nullable), `customerPhone` OPTIONAL (nullable).
   - `deposit`: `customerName` OPTIONAL (nullable), `customerPhone` OPTIONAL (nullable).
6. **Financial Session Guard:** Transactions cannot be created unless `activeSession !== null`. The UI shows a prominent banner and CTA to open a new financial day.
7. **Responsive Breakpoints:**
   - `compact` (`< 600px`): Phones (1-column cards, bottom tab bar).
   - `medium` (`600–900px`): Large phones landscape / small tablets (2-column grids, centered max-width forms).
   - `expanded` (`>= 900px`): Tablets (multi-column dashboard, side navigation rail, adaptive split views).
8. **State Layer:** Zustand with `AsyncStorage` persistence for theme, language, and Phase 1 mock state. TanStack Query `QueryClientProvider` is wired at root ready for Phase 3+ Supabase integration.

## 3. Core User Roles & Permissions
- **Company Owner (`owner`):** Full access to all modules, employees, permissions, wallets, InstaPay, sessions, reports, commissions, and settings.
- **Company Administrator (`admin`):** Granular permissions assigned by the owner (manage employees, manage transactions, manage wallets, manage commissions, open/close sessions, view reports).
- **Employee (`employee`):** Default: create transactions, view wallet balances, view permitted transactions. Cannot access reports, employees, commission rules, or open/close day unless explicitly granted.
- **Individual Account (`individual`):** Single-operator workspace acting as owner of their personal shop workspace.

## 4. Complete Screen Inventory

| # | Module | Screen Name | Route | Access |
|---|---|---|---|---|
| 1 | Auth | Login | `Login` | Public |
| 2 | Auth | Account Type & Register (Individual) | `RegisterIndividual` | Public |
| 3 | Auth | Register Company | `RegisterCompany` | Public |
| 4 | Auth | Forgot Password | `ForgotPassword` | Public |
| 5 | Auth | Password Recovery | `PasswordRecovery` | Public |
| 6 | Home | Home Dashboard | `HomeTab` / `Home` | All Authenticated |
| 7 | Home | Notifications | `Notifications` | All Authenticated |
| 8 | Transactions | Transactions History (+ Pending Tab) | `TransactionsTab` / `TransactionsList` | All Authenticated |
| 9 | Transactions | Create Transaction | `CreateTransaction` | All (Active Session Req.) |
| 10 | Transactions | Transaction Details & Audit History | `TransactionDetails` | All Authenticated |
| 11 | Transactions | Edit / Adjust Transaction | `EditTransaction` | Authorized + Session Rules |
| 12 | Wallets | Wallets & InstaPay Hub | `WalletsTab` / `WalletsList` | All Authenticated |
| 13 | Wallets | Wallet / InstaPay Form (Add/Edit) | `AccountForm` | Owner / Admin |
| 14 | Wallets | Wallet / InstaPay Details & History | `AccountDetails` | All Authenticated |
| 15 | Sessions | Financial Session Hub (Active/History) | `FinancialSession` | All (Actions restricted) |
| 16 | Sessions | Open Financial Day | `OpenSession` | Owner / Authorized Admin |
| 17 | Sessions | Close Financial Day & Reconciliation | `CloseSession` | Owner / Authorized Admin |
| 18 | Reports | Reports & Analytics Dashboard | `ReportsTab` / `Reports` | Owner / Authorized Admin |
| 19 | Employees | Employees List | `EmployeesList` | Owner / Authorized Admin |
| 20 | Employees | Add / Edit Employee | `EmployeeForm` | Owner / Authorized Admin |
| 21 | Employees | Employee Details & Permissions | `EmployeeDetails` | Owner / Authorized Admin |
| 22 | Employees | Reset Employee Password | `ResetEmployeePassword` | Owner / Authorized Admin |
| 23 | Settings | Settings & Profile Hub | `SettingsTab` / `Settings` | All Authenticated |
| 24 | Settings | Personal Profile | `ProfileEdit` | All Authenticated |
| 25 | Settings | Company Information | `CompanyInfo` | Owner / Admin |
| 26 | Settings | Commission Rules Configuration | `CommissionSettings` | Owner / Authorized Admin |
| 27 | Settings | Security & Notification Preferences | `SecuritySettings` | All Authenticated |

## 5. Navigation Architecture

```mermaid
flowchart TD
    Root["RootNavigator"] --> AuthCheck{"Authenticated?"}
    AuthCheck -- No --> AuthStack["Auth Stack"]
    AuthStack --> Login["Login"]
    AuthStack --> RegInd["Register Individual"]
    AuthStack --> RegComp["Register Company"]
    AuthStack --> Forgot["Forgot Password"]
    AuthStack --> Recover["Password Recovery"]

    AuthCheck -- Yes --> MainStack["Main App Stack"]
    MainStack --> Tabs["Adaptive Bottom Tabs / Tablet Rail"]
    Tabs --> HomeTab["Home Dashboard"]
    Tabs --> TxTab["Transactions & Pending"]
    Tabs --> WalletsTab["Wallets & InstaPay"]
    Tabs --> ReportsTab["Reports (Authorized Only)"]
    Tabs --> SettingsTab["Profile & Settings"]

    MainStack --> CreateTx["Create Transaction Modal/Screen"]
    MainStack --> TxDetails["Transaction Details"]
    MainStack --> EditTx["Edit Transaction"]
    MainStack --> AccForm["Add / Edit Account"]
    MainStack --> AccDetails["Account Details"]
    MainStack --> SessionHub["Financial Session Hub"]
    MainStack --> OpenDay["Open Financial Day"]
    MainStack --> CloseDay["Close Financial Day"]
    MainStack --> Notifications["Notifications"]
    MainStack --> EmpList["Employees List"]
    MainStack --> EmpForm["Add / Edit Employee"]
    MainStack --> EmpDetails["Employee Details & Permissions"]
    MainStack --> EmpReset["Reset Employee Password"]
    MainStack --> ProfileEdit["Personal Profile"]
    MainStack --> CompanyInfo["Company Information"]
    MainStack --> CommRules["Commission Rules"]
    MainStack --> SecSettings["Security & Notifications"]
```
