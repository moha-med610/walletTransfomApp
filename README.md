# Fawry Cash

Fawry Cash is an Expo / React Native application for managing money-transfer shop operations in Egypt. It supports Arabic (RTL) and English (LTR), light and dark themes, employee permissions, wallets and InstaPay accounts, financial sessions, transactions, and report exports.

> **Development status:** This project is still in active development. Before production use, apply and verify the Supabase migrations and Edge Function, complete the remaining password-recovery and transaction-edit flows, and run the database/RLS and device QA described in [PROJECT_PROGRESS.md](./PROJECT_PROGRESS.md).

## Stack

- Expo SDK 58, React Native 0.88, TypeScript
- React Navigation
- Supabase Auth, PostgreSQL, Row Level Security (RLS), Realtime, and Edge Functions
- Zustand for app/workspace state; TanStack Query for server operations
- React Hook Form and Zod for forms and validation
- Vitest for unit tests

## Requirements

- Node.js and npm
- A Supabase project for backend-backed app use
- Supabase CLI for applying migrations and deploying Edge Functions

## Install and run

```bash
npm install
cp .env.example .env
```

Set these client-safe values in `.env`:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Then start Expo:

```bash
npx expo start
```

Other platform commands:

```bash
npm run android
npm run ios
npm run web
```

The Expo client uses only the Supabase project URL and public anon key. **Never put a Supabase service-role key in `.env`, app code, or any `EXPO_PUBLIC_*` variable.**

## Supabase setup

Link the CLI to the intended project, then apply pending migrations:

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

Review pending migrations and confirm the target project before applying them. The migrations define the application schema, financial RPCs, RLS policies, and employee-account authorization.

Deploy the employee provisioning function using the exact function name called by the app:

```bash
npx supabase functions deploy create-employee
```

The `create-employee` function creates a confirmed email/password Auth user without sending an invitation email, then attaches the account to the manager’s workspace through a protected RPC. Ensure the function has access to `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. Configure `ALLOWED_ORIGINS` for each web origin if the web app is used. Keep the service-role key in Supabase’s server-side function secrets only.

Employees sign in from the app’s normal Login screen using the email address and initial password provided by their manager. Managers with the `manage_employees` permission can suspend and reactivate employees; suspension preserves transaction history.

## Useful commands

```bash
npm test
npx tsc --noEmit
npx expo lint
npx expo export --platform android
```

## Project layout

```text
src/
  components/      Shared UI, feedback, and layout components
  domain/          Business types, validation, and financial calculations
  hooks/           Query and app hooks
  i18n/            Arabic and English translations
  lib/             Supabase client and shared infrastructure
  navigation/      React Navigation configuration and permission gates
  screens/         Auth, home, transactions, wallets, sessions, reports,
                   employees, and settings screens
  services/        Supabase-backed application services
  store/           Zustand app and workspace state
  theme/           Theme context and design tokens
  utils/            Formatting and platform helpers
supabase/
  functions/        Supabase Edge Functions
  migrations/      Ordered PostgreSQL migrations
tests/unit/         Unit tests
```

## Current limitations

- The password recovery screen is not yet connected to a real Supabase password-reset flow.
- Audited atomic transaction editing is not yet implemented.
- Automated tests currently cover focused unit behavior; database, RLS, concurrency, navigation, and device testing remain to be completed.
