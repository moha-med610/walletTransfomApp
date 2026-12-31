ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS settled_amount NUMERIC(14,2) NOT NULL DEFAULT 0
    CHECK (settled_amount >= 0 AND settled_amount <= amount);

NOTIFY pgrst, 'reload schema';
