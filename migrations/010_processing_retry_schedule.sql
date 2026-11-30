ALTER TABLE public.processing_jobs
    ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ;
