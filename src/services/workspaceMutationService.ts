import { CommissionRulesPatch, InstaPayAccount, WalletAccount } from '../domain/types';
import { requireSupabase } from '../lib/supabase';
import { useFinanceStore } from '../store/useFinanceStore';
import { workspaceService } from './workspaceService';

export interface WorkspaceMutationResult {
  ok: boolean;
  error?: string;
  warning?: string;
}

async function finishMutation(): Promise<WorkspaceMutationResult> {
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

function companyId(): string {
  const id = useFinanceStore.getState().company.id;
  if (!id) throw new Error('Workspace data is not loaded');
  return id;
}

export const workspaceMutationService = {
  async updateProfile(payload: { fullName: string; phone: string }): Promise<WorkspaceMutationResult> {
    const client = requireSupabase();
    const userId = useFinanceStore.getState().currentUserId;
    const { error } = await client
      .from('profiles')
      .update({ full_name: payload.fullName.trim(), phone: payload.phone.trim() })
      .eq('id', userId)
      .select('id')
      .single();
    if (error) return { ok: false, error: error.message };
    return finishMutation();
  },

  async updateCompany(payload: {
    name: string;
    phone: string;
    email: string;
    address: string;
  }): Promise<WorkspaceMutationResult> {
    const { error } = await requireSupabase()
      .from('companies')
      .update({
        name: payload.name.trim(),
        phone: payload.phone.trim(),
        email: payload.email.trim(),
        address: payload.address.trim(),
      })
      .eq('id', companyId())
      .select('id')
      .single();
    if (error) return { ok: false, error: error.message };
    return finishMutation();
  },

  async saveWallet(
    payload: Omit<
      WalletAccount,
      | 'id'
      | 'companyId'
      | 'openingBalance'
      | 'grossBalance'
      | 'availableBalance'
      | 'ledgerBalance'
      | 'isActive'
      | 'createdAt'
    > & {
      id?: string;
    },
    isEdit: boolean
  ): Promise<WorkspaceMutationResult> {
    const client = requireSupabase();
    const values = {
      name: payload.name.trim(),
      provider: payload.provider,
      phone_number: payload.phoneNumber.trim(),
    };
    const result = isEdit
      ? await client
          .from('wallets')
          .update(values)
          .eq('id', payload.id ?? '')
          .eq('company_id', companyId())
          .select('id')
          .single()
      : await client.from('wallets').insert({ ...values, company_id: companyId() }).select('id').single();
    if (result.error) return { ok: false, error: result.error.message };
    return finishMutation();
  },

  async saveInstaPay(
    payload: Omit<
      InstaPayAccount,
      | 'id'
      | 'companyId'
      | 'openingBalance'
      | 'grossBalance'
      | 'availableBalance'
      | 'ledgerBalance'
      | 'isActive'
      | 'createdAt'
    > & {
      id?: string;
    },
    isEdit: boolean
  ): Promise<WorkspaceMutationResult> {
    const client = requireSupabase();
    const values = {
      name: payload.name.trim(),
      ipa_address: payload.ipaAddress.trim(),
      phone_number: payload.phoneNumber.trim(),
      bank_name: payload.bankName.trim(),
    };
    const result = isEdit
      ? await client
          .from('instapay_accounts')
          .update(values)
          .eq('id', payload.id ?? '')
          .eq('company_id', companyId())
          .select('id')
          .single()
      : await client.from('instapay_accounts').insert({ ...values, company_id: companyId() }).select('id').single();
    if (result.error) return { ok: false, error: result.error.message };
    return finishMutation();
  },

  async setAccountActive(
    accountType: 'wallet' | 'instapay',
    accountId: string,
    isActive: boolean
  ): Promise<WorkspaceMutationResult> {
    const table = accountType === 'wallet' ? 'wallets' : 'instapay_accounts';
    const { error } = await requireSupabase()
      .from(table)
      .update({ is_active: isActive })
      .eq('id', accountId)
      .eq('company_id', companyId())
      .select('id')
      .single();
    if (error) return { ok: false, error: error.message };
    return finishMutation();
  },

  async saveCommissionRules(rules: CommissionRulesPatch): Promise<WorkspaceMutationResult> {
    const client = requireSupabase();
    const { error } = await client.rpc('save_commission_rules', {
      p_withdrawal: rules.withdrawal ?? {},
      p_deposit: rules.deposit ?? {},
    });
    if (error) return { ok: false, error: error.message };
    return finishMutation();
  },

  async markNotificationRead(notificationId: string): Promise<WorkspaceMutationResult> {
    const { error } = await requireSupabase()
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('company_id', companyId())
      .select('id')
      .single();
    if (error) return { ok: false, error: error.message };
    return finishMutation();
  },

  async markAllNotificationsRead(): Promise<WorkspaceMutationResult> {
    const client = requireSupabase();
    const userId = useFinanceStore.getState().currentUserId;
    const { error } = await client
      .from('notifications')
      .update({ is_read: true })
      .eq('company_id', companyId())
      .or(`user_id.is.null,user_id.eq.${userId}`);
    if (error) return { ok: false, error: error.message };
    return finishMutation();
  },
};
