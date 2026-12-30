-- Signup assigns every new workspace owner the seeded owner role.
-- Restore the seed if it is missing from an existing database.
INSERT INTO public.roles (code, name_en, name_ar)
VALUES ('owner', 'Company Owner', 'مالك الشركة')
ON CONFLICT (code) DO NOTHING;
