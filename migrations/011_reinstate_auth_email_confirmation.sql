DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS on_auth_user_auto_confirm ON auth.users;
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.auto_confirm_new_user();
