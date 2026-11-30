ALTER TABLE public.library_items
    ADD COLUMN favorite boolean NOT NULL DEFAULT false,
    ADD COLUMN archived boolean NOT NULL DEFAULT false,
    ADD COLUMN tags jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN collections jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD CONSTRAINT library_items_tags_check CHECK (
        jsonb_typeof(tags) = 'array' AND jsonb_array_length(tags) <= 24
        AND NOT jsonb_path_exists(tags, '$[*] ? (@.type() != "string")')
    ),
    ADD CONSTRAINT library_items_collections_check CHECK (
        jsonb_typeof(collections) = 'array' AND jsonb_array_length(collections) <= 24
        AND NOT jsonb_path_exists(collections, '$[*] ? (@.type() != "string")')
    );

CREATE INDEX idx_library_items_user_archived_created
    ON public.library_items (user_id, archived, created_at DESC, id DESC);
CREATE INDEX idx_library_items_tags ON public.library_items USING gin (tags jsonb_path_ops);
CREATE INDEX idx_library_items_collections ON public.library_items USING gin (collections jsonb_path_ops);
