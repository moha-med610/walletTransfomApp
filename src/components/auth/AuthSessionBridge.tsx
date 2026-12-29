import { useEffect } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { useFinanceStore } from '../../store/useFinanceStore';
import { workspaceService } from '../../services/workspaceService';
import { waitForWorkspaceSetup } from '../../services/authLifecycle';
import { supabaseApi } from '../../services/supabaseApi';

/**
 * Restores the authenticated Supabase workspace and keeps it synchronized.
 */
export function AuthSessionBridge() {
  const setWorkspace = useFinanceStore((s) => s.setWorkspace);
  const clearWorkspace = useFinanceStore((s) => s.clearWorkspace);
  const setAuthLoading = useFinanceStore((s) => s.setAuthLoading);
  const setAuthError = useFinanceStore((s) => s.setAuthError);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      clearWorkspace();
      return;
    }
    const client = supabase;

    let mounted = true;
    let requestId = 0;
    let loadingUserId: string | null = null;
    let activeChannel: ReturnType<typeof client.channel> | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;

    const stopRealtime = () => {
      if (activeChannel) {
        void client.removeChannel(activeChannel);
        activeChannel = null;
      }
      if (refreshTimer) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
      }
    };

    const startRealtime = (companyId: string) => {
      stopRealtime();
      const tables = [
        'companies',
        'company_members',
        'member_permissions',
        'wallets',
        'instapay_accounts',
        'financial_sessions',
        'session_opening_balances',
        'transactions',
        'transaction_status_history',
        'transaction_adjustments',
        'commission_rules',
        'notifications',
      ] as const;
      const channel = client.channel(`workspace:${companyId}`);
      for (const table of tables) {
        const filter =
          table === 'companies'
            ? `id=eq.${companyId}`
            : table === 'member_permissions'
              ? undefined
              : `company_id=eq.${companyId}`;
        channel.on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table,
            ...(filter ? { filter } : {}),
          },
          () => {
            if (refreshTimer) clearTimeout(refreshTimer);
            refreshTimer = setTimeout(() => {
              refreshTimer = null;
              void workspaceService.refreshCurrent().catch((error: unknown) => {
                if (mounted) {
                  setAuthError(error instanceof Error ? error.message : String(error));
                }
              });
            }, 200);
          }
        );
      }
      activeChannel = channel.subscribe((status) => {
        if (!mounted) return;
        if (status === 'SUBSCRIBED') {
          setAuthError(null);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setAuthError('Live updates are temporarily unavailable. Data will refresh after the next server action.');
        }
      });
    };

    const synchronizeSession = async (session: Session | null) => {
      if (session) {
        const currentState = useFinanceStore.getState();
        if (currentState.isAuthenticated && currentState.currentUserId === session.user.id) return;
        if (loadingUserId === session.user.id) return;
      }

      const currentRequestId = ++requestId;
      if (!session) {
        loadingUserId = null;
        stopRealtime();
        clearWorkspace();
        return;
      }
      loadingUserId = session.user.id;

      setAuthLoading(true);
      setAuthError(null);
      try {
        await waitForWorkspaceSetup();
        if (!mounted || currentRequestId !== requestId) return;
        const metadata = session.user.user_metadata;
        const accountType = metadata.account_type;
        const companyName = metadata.company_name;
        const ownerName = metadata.full_name;
        const phone = metadata.phone;
        if (
          (accountType === 'company' || accountType === 'individual') &&
          typeof companyName === 'string' &&
          typeof ownerName === 'string' &&
          typeof phone === 'string' &&
          session.user.email
        ) {
          const { error } = await supabaseApi.bootstrapWorkspace({
            p_account_type: accountType,
            p_company_name: companyName,
            p_owner_name: ownerName,
            p_phone: phone,
            p_email: session.user.email,
          });
          if (error) throw new Error(error.message);
        }
        const workspace = await workspaceService.load(session.user.id);
        if (mounted && currentRequestId === requestId) {
          setWorkspace(workspace);
          startRealtime(workspace.company.id);
        }
      } catch (error) {
        if (mounted && currentRequestId === requestId) {
          clearWorkspace();
          setAuthError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (mounted && currentRequestId === requestId) {
          loadingUserId = null;
          setAuthLoading(false);
        }
      }
    };

    setAuthLoading(true);
    client.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        clearWorkspace();
        setAuthError(error.message);
        return;
      }
      void synchronizeSession(data.session);
    });

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      setTimeout(() => {
        if (mounted) void synchronizeSession(session);
      }, 0);
    });

    return () => {
      mounted = false;
      requestId += 1;
      stopRealtime();
      listener.subscription.unsubscribe();
    };
  }, [clearWorkspace, setAuthError, setAuthLoading, setWorkspace]);

  return null;
}
