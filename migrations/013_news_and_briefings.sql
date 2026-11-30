CREATE TABLE public.news_articles (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    source_key varchar(64) NOT NULL,
    source varchar(100) NOT NULL,
    title varchar(300) NOT NULL,
    url text NOT NULL CHECK (char_length(url) <= 2048 AND url LIKE 'https://%'),
    topic varchar(64) NOT NULL,
    region varchar(64) NOT NULL,
    published_at timestamptz,
    seen_at timestamptz NOT NULL,
    saved boolean NOT NULL DEFAULT false,
    CONSTRAINT uq_news_articles_owner_url UNIQUE (user_id, url)
);

CREATE INDEX idx_news_articles_owner_dates ON public.news_articles (user_id, published_at, id);

CREATE TABLE public.news_feed_status (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    source_key varchar(64) NOT NULL,
    attempted_at timestamptz NOT NULL,
    checked_at timestamptz,
    latest_published_at timestamptz,
    failed boolean NOT NULL DEFAULT false,
    PRIMARY KEY (user_id, source_key)
);

CREATE TABLE public.news_briefings (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL,
    q varchar(160),
    topic varchar(64),
    region varchar(64),
    articles json NOT NULL CHECK (
        json_typeof(articles) = 'array' AND json_array_length(articles) BETWEEN 1 AND 5
    )
);

CREATE INDEX idx_news_briefings_owner_created ON public.news_briefings (user_id, created_at, id);

ALTER TABLE public.news_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.news_feed_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.news_briefings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.news_articles, public.news_feed_status, public.news_briefings FROM anon, authenticated;
