import { PermissionKey } from '../domain/types';
import { requireSupabase } from '../lib/supabase';
import { useFinanceStore } from '../store/useFinanceStore';
import { workspaceService } from './workspaceService';
import { WorkspaceMutationResult } from './workspaceMutationService';

const employeeErrorMessages: Record<string, string> = {
  origin_not_allowed: 'Add this app origin to the create-employee ALLOWED_ORIGINS secret.',
  server_configuration_error: 'The create-employee Edge Function is missing required Supabase secrets.',
  unauthorized: 'Your session expired. Sign in again and retry.',
  forbidden: 'Your account is missing the manage_employees permission.',
  authorization_unavailable: 'The Edge Function could not verify your employee-management permission.',
  invalid_request: 'Check the employee name, email, password (8-128 characters), Egyptian phone number, role, and permissions.',
  workspace_lookup_failed: 'The manager workspace could not be found.',
  employee_create_failed: 'Supabase Auth could not create this employee. Check whether the email is already in use.',
  employee_attach_failed: 'The employee account could not be added to the workspace. Apply migration 0008.',
  employee_cleanup_required: 'Employee setup failed and its Auth account could not be removed. Check Supabase Auth and Edge Function logs.',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function responseField(value: unknown, field: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const fieldValue = value[field];
  return typeof fieldValue === 'string' ? fieldValue : undefined;
}

function unreadableEmployeeErrorMessage(error: Error): string {
  return error.message === 'Edge Function returned a non-2xx status code'
    ? 'The create-employee request failed, but its response details could not be read. Reload the updated app and retry.'
    : error.message;
}

async function employeeCreationFailureMessage(error: Error): Promise<string> {
  const context = isRecord(error) ? error.context : undefined;
  if (!isRecord(context) || typeof context.status !== 'number' || typeof context.clone !== 'function') {
    return unreadableEmployeeErrorMessage(error);
  }

  const status = context.status;
  let body: unknown;
  try {
    const response = context.clone();
    if (!isRecord(response) || typeof response.json !== 'function') {
      return `${error.message} (HTTP ${status})`;
    }
    body = await response.json();
  } catch {
    return `${error.message} (HTTP ${status})`;
  }

  const code = responseField(body, 'error');
  if (!code && status === 404) {
    return 'The create-employee Edge Function was not found. Deploy it using this exact name. (HTTP 404)';
  }
  if (!code) return `${error.message} (HTTP ${status})`;
  const reason = responseField(body, 'reason');
  const message = employeeErrorMessages[code] ?? `Employee creation failed (${code}).`;
  return reason
    ? `${message} (HTTP ${status}; diagnostic: ${reason})`
    : `${message} (HTTP ${status})`;
}

function currentCompanyId(): string {
  const id = useFinanceStore.getState().company.id;
  if (!id) throw new Error('Workspace data is not loaded');
  return id;
}

async function refreshAfterWrite(): Promise<WorkspaceMutationResult> {
  try {
    await workspaceService.refreshCurrent();
    return { ok: true };
  } catch (error) {
    return {
      ok: true,
      warning: error instanceof Error ? error.message : String(error),
    };
  }
}

export const employeeService = {
  async create(payload: {
    fullName: string;
    phone: string;
    email: string;
    password: string;
    role: 'admin' | 'employee';
    permissions: PermissionKey[];
  }): Promise<WorkspaceMutationResult> {
    const { error } = await requireSupabase().functions.invoke('create-employee', {
      body: {
        fullName: payload.fullName.trim(),
        phone: payload.phone.trim(),
        email: payload.email.trim().toLowerCase(),
        password: payload.password,
        role: payload.role,
        permissions: payload.permissions,
      },
    });
    if (error) return { ok: false, error: await employeeCreationFailureMessage(error) };
    return refreshAfterWrite();
  },

  async update(payload: {
    memberId: string;
    fullName: string;
    phone: string;
    role: 'admin' | 'employee';
    permissions: PermissionKey[];
  }): Promise<WorkspaceMutationResult> {
    const supabase = requireSupabase();
    const { data: membership, error: membershipError } = await supabase
      .from('company_members')
      .select('id')
      .eq('user_id', payload.memberId)
      .eq('company_id', currentCompanyId())
      .maybeSingle();
    if (membershipError) return { ok: false, error: membershipError.message };
    if (!membership) {
      return { ok: false, error: 'Employee membership was not found in this workspace.' };
    }

    const { error } = await supabase.rpc('update_company_member', {
      p_member_id: membership.id,
      p_full_name: payload.fullName.trim(),
      p_phone: payload.phone.trim(),
      p_role_code: payload.role,
      p_permissions: payload.permissions,
    });
    if (error) return { ok: false, error: error.message };
    return refreshAfterWrite();
  },

  async setActive(memberId: string, isActive: boolean): Promise<WorkspaceMutationResult> {
    const { data, error } = await requireSupabase()
      .from('company_members')
      .update({ is_active: isActive })
      .eq('user_id', memberId)
      .eq('company_id', currentCompanyId())
      .select('id')
      .maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (!data) {
      return { ok: false, error: 'Employee membership was not found or cannot be changed.' };
    }
    return refreshAfterWrite();
  },
};
