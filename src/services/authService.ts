import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { supabaseApi } from './supabaseApi';
import { duringWorkspaceSetup } from './authLifecycle';

export interface AuthResult {
  ok: boolean;
  error?: string;
}

/**
 * Unified Auth Service (Phase 4):
 * - Uses real Supabase Auth + bootstrap_workspace RPC when EXPO_PUBLIC_SUPABASE_* is configured.
 * - Fails closed when Supabase is not configured; authentication is never simulated.
 */
export const authService = {
  async signIn(email: string, password: string): Promise<AuthResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { ok: false, error: 'Supabase is not configured. Authentication is unavailable.' };
    }

    const { error } = await supabaseApi.signIn(email.trim(), password);
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  },

  async registerCompany(payload: {
    companyName: string;
    ownerName: string;
    phone: string;
    email: string;
    password: string;
  }): Promise<AuthResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { ok: false, error: 'Supabase is not configured. Registration is unavailable.' };
    }

    return duringWorkspaceSetup(async () => {
      const { data, error } = await supabaseApi.signUp(payload.email.trim(), payload.password, {
        full_name: payload.ownerName.trim(),
        phone: payload.phone.trim(),
        account_type: 'company',
        company_name: payload.companyName.trim(),
      });
      if (error) {
        return { ok: false, error: error.message };
      }

      if (data.session) {
        const { error: wsError } = await supabaseApi.bootstrapWorkspace({
          p_account_type: 'company',
          p_company_name: payload.companyName.trim(),
          p_owner_name: payload.ownerName.trim(),
          p_phone: payload.phone.trim(),
          p_email: payload.email.trim(),
        });
        if (wsError) return { ok: false, error: wsError.message };
      }
      return { ok: true };
    });
  },

  async registerIndividual(payload: {
    fullName: string;
    phone: string;
    email: string;
    password: string;
  }): Promise<AuthResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { ok: false, error: 'Supabase is not configured. Registration is unavailable.' };
    }

    return duringWorkspaceSetup(async () => {
      const { data, error } = await supabaseApi.signUp(payload.email.trim(), payload.password, {
        full_name: payload.fullName.trim(),
        phone: payload.phone.trim(),
        account_type: 'individual',
        company_name: payload.fullName.trim(),
      });
      if (error) {
        return { ok: false, error: error.message };
      }

      if (data.session) {
        const { error: wsError } = await supabaseApi.bootstrapWorkspace({
          p_account_type: 'individual',
          p_company_name: payload.fullName.trim(),
          p_owner_name: payload.fullName.trim(),
          p_phone: payload.phone.trim(),
          p_email: payload.email.trim(),
        });
        if (wsError) return { ok: false, error: wsError.message };
      }
      return { ok: true };
    });
  },

  async sendPasswordReset(email: string): Promise<AuthResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { ok: false, error: 'Supabase is not configured. Password recovery is unavailable.' };
    }
    const { error } = await supabaseApi.sendPasswordReset(email.trim());
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  },

  async signOut(): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase is not configured. Sign out is unavailable.');
    }
    const { error } = await supabaseApi.signOut();
    if (error) throw new Error(error.message);
  },
};
