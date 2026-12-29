import { createClient } from 'npm:@supabase/supabase-js@2';
import { z } from 'npm:zod@4';

const permissions = [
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
] as const;

const createEmployeeSchema = z.object({
  email: z.email().max(254),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().regex(/^01[0125][0-9]{8}$/),
  password: z.string().min(8).max(128),
  role: z.enum(['admin', 'employee']),
  permissions: z.array(z.enum(permissions)).max(permissions.length),
}).strict();

const originAllowlist = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

function response(
  body: Record<string, string>,
  status: number,
  origin: string | null
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Vary: 'Origin',
  };
  if (origin && originAllowlist.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Headers'] = 'authorization, apikey, content-type, x-client-info';
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('origin');
  if (origin && !originAllowlist.includes(origin)) {
    return response({ error: 'origin_not_allowed' }, 403, null);
  }
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': origin ?? '',
        'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      },
    });
  }
  if (request.method !== 'POST') {
    return response({ error: 'method_not_allowed' }, 405, origin);
  }

  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return response({ error: 'unauthorized' }, 401, origin);
  }

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceRoleKey) {
    return response({ error: 'server_configuration_error' }, 500, origin);
  }

  const callerClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser();
  if (userError || !userData.user) {
    return response({ error: 'unauthorized' }, 401, origin);
  }

  const { data: allowed, error: permissionError } = await callerClient.rpc('has_permission', {
    perm_code: 'manage_employees',
  });
  if (permissionError) {
    return response(
      { error: 'authorization_unavailable', reason: permissionError.code ?? 'unknown' },
      503,
      origin
    );
  }
  if (allowed !== true) return response({ error: 'forbidden' }, 403, origin);

  let payload: z.infer<typeof createEmployeeSchema>;
  try {
    payload = createEmployeeSchema.parse(await request.json());
  } catch {
    return response({ error: 'invalid_request' }, 400, origin);
  }

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: membership, error: membershipError } = await adminClient
    .from('company_members')
    .select('company_id')
    .eq('user_id', userData.user.id)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (membershipError || !membership?.company_id) {
    return response({ error: 'workspace_lookup_failed' }, 500, origin);
  }

  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email: payload.email.trim().toLowerCase(),
    password: payload.password,
    email_confirm: true,
    user_metadata: { full_name: payload.fullName, phone: payload.phone },
    app_metadata: { employee_invite_company_id: membership.company_id },
  });
  if (createError || !created.user) {
    return response(
      { error: 'employee_create_failed', reason: createError?.code ?? 'unknown' },
      createError?.code === 'email_exists' ? 409 : 400,
      origin
    );
  }

  const { error: attachError } = await callerClient.rpc('attach_invited_member', {
    p_invited_user_id: created.user.id,
    p_role_code: payload.role,
    p_permissions: payload.permissions,
  });
  if (attachError) {
    const { error: cleanupError } = await adminClient.auth.admin.deleteUser(created.user.id);
    if (cleanupError) {
      return response(
        { error: 'employee_cleanup_required', reason: cleanupError.code ?? 'unknown' },
        500,
        origin
      );
    }
    return response(
      { error: 'employee_attach_failed', reason: attachError.code ?? 'unknown' },
      400,
      origin
    );
  }

  return response({ status: 'created' }, 201, origin);
});
