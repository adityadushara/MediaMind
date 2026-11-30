CREATE TABLE public.automation_rules (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    kind varchar(32) NOT NULL CHECK (kind IN ('news_briefing', 'topic_alert')),
    schedule jsonb NOT NULL CHECK (
        jsonb_typeof(schedule) = 'object'
        AND schedule->>'freq' IN ('daily', 'weekly')
        AND schedule->>'time' ~ '^[0-9]{2}:[0-9]{2}$'
        AND (
            schedule->>'freq' = 'daily'
            OR (
                schedule->'weekdays' IS NOT NULL
                AND jsonb_typeof(schedule->'weekdays') = 'array'
                AND jsonb_array_length(schedule->'weekdays') BETWEEN 1 AND 7
            )
        )
    ),
    timezone varchar(64) NOT NULL,
    params jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(params) = 'object'),
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_automation_rules_user ON public.automation_rules (user_id, created_at DESC, id DESC);

CREATE TABLE public.automation_runs (
    id uuid PRIMARY KEY,
    rule_id uuid NOT NULL REFERENCES public.automation_rules(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    scheduled_for timestamptz NOT NULL,
    status varchar(16) NOT NULL CHECK (status IN ('succeeded', 'failed', 'skipped')),
    detail text,
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    CONSTRAINT uq_automation_runs_rule_slot UNIQUE (rule_id, scheduled_for)
);

CREATE INDEX idx_automation_runs_rule ON public.automation_runs (rule_id, scheduled_for DESC);

CREATE TABLE public.notifications (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    kind varchar(32) NOT NULL CHECK (kind IN ('briefing', 'topic_alert')),
    title varchar(200) NOT NULL,
    body text NOT NULL DEFAULT '',
    payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz
);

CREATE INDEX idx_notifications_user_created ON public.notifications (user_id, created_at DESC, id DESC);

ALTER TABLE public.automation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.automation_rules, public.automation_runs, public.notifications FROM anon, authenticated;
