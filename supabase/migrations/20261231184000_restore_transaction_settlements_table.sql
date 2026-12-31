DO $migration$
DECLARE
  v_created BOOLEAN := FALSE;
BEGIN
  IF to_regclass('public.transaction_settlements') IS NULL THEN
    CREATE TABLE public.transaction_settlements (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE RESTRICT,
      session_id UUID NOT NULL REFERENCES public.financial_sessions(id) ON DELETE RESTRICT,
      amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
      idempotency_key TEXT NOT NULL,
      settled_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
      settled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT transaction_settlements_company_idempotency_key_key
        UNIQUE (company_id, idempotency_key)
    );
    v_created := TRUE;
  END IF;

  IF v_created THEN
    CREATE INDEX idx_transaction_settlements_transaction
      ON public.transaction_settlements (company_id, transaction_id, settled_at, id);

    ALTER TABLE public.transaction_settlements ENABLE ROW LEVEL SECURITY;
    CREATE POLICY transaction_settlements_select
      ON public.transaction_settlements
      FOR SELECT
      USING (
        company_id = public.current_user_company_id()
        AND (
          public.has_permission('view_balances')
          OR public.has_permission('view_reports')
        )
      );

    REVOKE ALL ON public.transaction_settlements FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON public.transaction_settlements TO authenticated;
  END IF;
END;
$migration$;

DO $publication$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'transaction_settlements'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.transaction_settlements';
  END IF;
END;
$publication$;

NOTIFY pgrst, 'reload schema';
