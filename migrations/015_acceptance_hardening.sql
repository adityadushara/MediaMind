DO $$
DECLARE existing_constraint text;
BEGIN
    SELECT conname INTO existing_constraint
    FROM pg_constraint
    WHERE conrelid = 'public.identification_candidates'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%resolution_status%';
    IF existing_constraint IS NOT NULL THEN
        EXECUTE format(
            'ALTER TABLE public.identification_candidates DROP CONSTRAINT %I', existing_constraint
        );
    END IF;
END $$;

ALTER TABLE public.identification_candidates
    ADD CONSTRAINT identification_candidates_resolution_status_check
    CHECK (resolution_status IN ('pending', 'accepted', 'rejected', 'dismissed', 'resolved'));

ALTER TABLE public.evaluation_runs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.evaluation_runs FROM anon, authenticated;
