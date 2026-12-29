import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FunctionsHttpError } from '@supabase/supabase-js';

const { invoke, from } = vi.hoisted(() => ({ invoke: vi.fn(), from: vi.fn() }));

vi.mock('../../src/lib/supabase', () => ({
  requireSupabase: () => ({ functions: { invoke }, from }),
}));

vi.mock('../../src/store/useFinanceStore', () => ({
  useFinanceStore: { getState: () => ({ company: { id: 'company-1' } }) },
}));

import { employeeService } from '../../src/services/employeeService';

describe('employee creation errors', () => {
  beforeEach(() => {
    invoke.mockReset();
    from.mockReset();
  });

  it('shows the function diagnostic from a native-style response object', async () => {
    invoke.mockResolvedValue({
      error: new FunctionsHttpError({
        status: 400,
        clone: () => ({
          json: async () => ({ error: 'invalid_request', reason: 'invalid_password' }),
        }),
      }),
    });

    const result = await employeeService.create({
      fullName: ' Test Employee ',
      phone: '01012345678',
      email: 'TEST@EXAMPLE.COM',
      password: 'initial-password',
      role: 'employee',
      permissions: [],
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('Expected employee creation to fail');
    expect(result.error).toContain('8-128 characters');
    expect(result.error).toContain('invalid_password');
    expect(invoke).toHaveBeenCalledWith('create-employee', {
      body: {
        fullName: 'Test Employee',
        phone: '01012345678',
        email: 'test@example.com',
        password: 'initial-password',
        role: 'employee',
        permissions: [],
      },
    });
  });

  it('explains when the deployed function name does not exist', async () => {
    invoke.mockResolvedValue({
      error: new FunctionsHttpError({
        status: 404,
        clone: () => ({ json: async () => ({ message: 'Function not found' }) }),
      }),
    });

    const result = await employeeService.create({
      fullName: 'Test Employee',
      phone: '01012345678',
      email: 'test@example.com',
      password: 'initial-password',
      role: 'employee',
      permissions: [],
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('Expected employee creation to fail');
    expect(result.error).toContain('create-employee');
    expect(result.error).toContain('HTTP 404');
  });

  it('does not surface Supabase’s generic HTTP error when no response is available', async () => {
    invoke.mockResolvedValue({ error: new FunctionsHttpError(undefined) });

    const result = await employeeService.create({
      fullName: 'Test Employee',
      phone: '01012345678',
      email: 'test@example.com',
      password: 'initial-password',
      role: 'employee',
      permissions: [],
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('Expected employee creation to fail');
    expect(result.error).toContain('response details could not be read');
    expect(result.error).toContain('Reload the updated app');
    expect(result.error).not.toBe('Edge Function returned a non-2xx status code');
  });

  it('suspends by Auth user ID instead of the membership row ID', async () => {
    const query = {
      update: vi.fn(),
      eq: vi.fn(),
      select: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    query.update.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    query.select.mockReturnValue(query);
    from.mockReturnValue(query);

    const result = await employeeService.setActive('auth-user-id', false);

    expect(from).toHaveBeenCalledWith('company_members');
    expect(query.update).toHaveBeenCalledWith({ is_active: false });
    expect(query.eq).toHaveBeenNthCalledWith(1, 'user_id', 'auth-user-id');
    expect(query.eq).toHaveBeenNthCalledWith(2, 'company_id', 'company-1');
    expect(result).toMatchObject({
      ok: false,
      error: 'Employee membership was not found or cannot be changed.',
    });
  });
});
