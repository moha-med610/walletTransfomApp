import { PermissionKey } from './types';

export const ADMIN_DEFAULT_PERMISSIONS: PermissionKey[] = [
  'manage_employees',
  'manage_wallets',
  'manage_commissions',
  'create_transactions',
  'edit_transactions',
  'cancel_transactions',
  'override_commission',
  'manage_sessions',
  'view_reports',
  'view_balances',
];

export const EMPLOYEE_DEFAULT_PERMISSIONS: PermissionKey[] = [
  'create_transactions',
  'view_balances',
];
