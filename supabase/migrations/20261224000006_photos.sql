-- CueWho release 2B. Photos: a selfie on a meeting, and a small picture of each side of a card, when the member chooses.
-- The picture bytes live here, in the database, behind the same owner row rule as every other record. The service
-- login can add and read a photo; it cannot change or delete one. The limits the service enforces are repeated here
-- as rules of the table, so a mistake in the service cannot store what the design forbids.
BEGIN;

-- Photos are switched on per account, and are off unless switched on. The accounts that exist when this runs are
-- the two founders' (Stage 2 design, decision 4).
ALTER TABLE cue.accounts ADD COLUMN photos boolean NOT NULL DEFAULT false;
UPDATE cue.accounts SET photos = true;

CREATE TABLE cue.photos (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES cue.accounts(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('selfie','card')),
    meeting_id uuid,
    person_id uuid,
    side smallint,
    jpeg bytea NOT NULL,
    bytes integer NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    -- The notice the member had accepted, and when they ticked consent (selfie) or chose to keep the picture (card).
    notice_version text NOT NULL CHECK (length(notice_version) <= 40),
    consented_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    FOREIGN KEY (owner_id,meeting_id) REFERENCES cue.meetings(owner_id,id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id,person_id) REFERENCES cue.people(owner_id,id) ON DELETE CASCADE,
    CONSTRAINT photos_belongs CHECK (
        (kind = 'selfie' AND meeting_id IS NOT NULL AND person_id IS NULL AND side IS NULL) OR
        (kind = 'card' AND person_id IS NOT NULL AND meeting_id IS NULL AND side IS NOT NULL AND side IN (1,2))),
    CONSTRAINT photos_count CHECK (bytes = octet_length(jpeg)),
    CONSTRAINT photos_limits CHECK (
        (kind = 'selfie' AND bytes <= 307200 AND width BETWEEN 200 AND 1280 AND height BETWEEN 200 AND 1280) OR
        (kind = 'card' AND bytes <= 122880 AND width BETWEEN 120 AND 800 AND height BETWEEN 120 AND 800)),
    CONSTRAINT photos_jpeg CHECK (octet_length(jpeg) >= 4 AND get_byte(jpeg,0) = 255 AND get_byte(jpeg,1) = 216 AND get_byte(jpeg,2) = 255)
);
CREATE UNIQUE INDEX photos_one_selfie ON cue.photos (owner_id,meeting_id) WHERE kind = 'selfie';
CREATE UNIQUE INDEX photos_one_side ON cue.photos (owner_id,person_id,side) WHERE kind = 'card';
ALTER TABLE cue.photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE cue.photos FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_photos ON cue.photos USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
REVOKE ALL ON cue.photos FROM PUBLIC;
GRANT SELECT, INSERT ON cue.photos TO cue_service;

ALTER TABLE cue.erasures DROP CONSTRAINT erasures_kind_check;
ALTER TABLE cue.erasures ADD CONSTRAINT erasures_kind_check CHECK (kind IN ('person','fact','link','task','project','request','account','meeting','photo'));

CREATE OR REPLACE FUNCTION cue.erase_record(p_kind text, p_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    receipt uuid := pg_catalog.gen_random_uuid();
    removed integer;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    IF p_kind IS NULL OR p_kind NOT IN ('person','fact','link','task','project','request','meeting','photo') THEN RAISE EXCEPTION 'cue: unknown kind'; END IF;
    IF p_id IS NULL THEN RETURN NULL; END IF;

    IF p_kind = 'person' THEN
        PERFORM 1 FROM cue.people WHERE owner_id = acct AND id = p_id;
        IF NOT FOUND THEN RETURN NULL; END IF;
        -- Shortlists that named them, were to introduce them, or used a route through them, are out of date.
        UPDATE cue.requests r SET status = 'stale'
         WHERE r.owner_id = acct AND r.status <> 'stale' AND EXISTS (
               SELECT 1 FROM cue.recommendations c
                WHERE c.owner_id = acct AND c.request_id = r.id
                  AND (c.person_id = p_id OR c.basis->>'target' = p_id::text
                       OR c.link_id IN (SELECT l.id FROM cue.links l WHERE l.owner_id = acct AND (l.via_id = p_id OR l.target_id = p_id))));
        -- Their id leaves every question's dismissed, unaided and focus lists. A question focused on them is out of date.
        UPDATE cue.requests r SET
               status = CASE WHEN r.filters->>'focus' = p_id::text THEN 'stale' ELSE r.status END,
               filters = pg_catalog.jsonb_set(pg_catalog.jsonb_set(
                   CASE WHEN r.filters->>'focus' = p_id::text THEN pg_catalog.jsonb_set(r.filters, '{focus}', '""'::jsonb) ELSE r.filters END,
                   '{omit}', COALESCE((SELECT pg_catalog.jsonb_agg(x) FROM pg_catalog.jsonb_array_elements(COALESCE(r.filters->'omit', '[]'::jsonb)) x WHERE x <> pg_catalog.to_jsonb(p_id::text)), '[]'::jsonb)),
                   '{unaided}', COALESCE((SELECT pg_catalog.jsonb_agg(x) FROM pg_catalog.jsonb_array_elements(COALESCE(r.filters->'unaided', '[]'::jsonb)) x WHERE x <> pg_catalog.to_jsonb(p_id::text)), '[]'::jsonb))
         WHERE r.owner_id = acct AND pg_catalog.strpos(r.filters::text, p_id::text) > 0;
        DELETE FROM cue.people WHERE owner_id = acct AND id = p_id;
    ELSIF p_kind = 'fact' THEN
        PERFORM 1 FROM cue.facts WHERE owner_id = acct AND id = p_id;
        IF NOT FOUND THEN RETURN NULL; END IF;
        UPDATE cue.requests r SET status = 'stale'
         WHERE r.owner_id = acct AND r.status <> 'stale' AND EXISTS (
               SELECT 1 FROM cue.recommendations c
                WHERE c.owner_id = acct AND c.request_id = r.id
                  AND (EXISTS (SELECT 1 FROM cue.citations t WHERE t.owner_id = acct AND t.recommendation_id = c.id AND t.fact_id = p_id)
                       OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(COALESCE(c.basis->'refs', '[]'::jsonb)) e WHERE e->>0 = p_id::text)));
        DELETE FROM cue.facts WHERE owner_id = acct AND id = p_id;
    ELSIF p_kind = 'link' THEN
        PERFORM 1 FROM cue.links WHERE owner_id = acct AND id = p_id;
        IF NOT FOUND THEN RETURN NULL; END IF;
        UPDATE cue.requests r SET status = 'stale'
         WHERE r.owner_id = acct AND r.status <> 'stale'
           AND EXISTS (SELECT 1 FROM cue.recommendations c WHERE c.owner_id = acct AND c.request_id = r.id AND c.link_id = p_id);
        DELETE FROM cue.links WHERE owner_id = acct AND id = p_id;
    ELSIF p_kind = 'task' THEN
        DELETE FROM cue.tasks WHERE owner_id = acct AND id = p_id;      -- its history lines stay, no longer tied to it
    ELSIF p_kind = 'project' THEN
        DELETE FROM cue.projects WHERE owner_id = acct AND id = p_id;   -- its questions and follow-ups stay, detached
    ELSIF p_kind = 'photo' THEN
        DELETE FROM cue.photos WHERE owner_id = acct AND id = p_id;     -- the meeting or the person it was on stays
    ELSIF p_kind = 'meeting' THEN
        -- A meeting is a `met` history line; its meetings row goes with it. Any other history line is left alone.
        DELETE FROM cue.events WHERE owner_id = acct AND id = p_id AND kind = 'met';
    ELSE
        DELETE FROM cue.requests WHERE owner_id = acct AND id = p_id;   -- with its needs, shortlist, drafts and review
    END IF;
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed = 0 THEN RETURN NULL; END IF;

    DELETE FROM cue.erasures WHERE expires_at < CURRENT_TIMESTAMP;
    INSERT INTO cue.erasures (id, kind, record_id, expires_at) VALUES (receipt, p_kind, p_id, CURRENT_TIMESTAMP + interval '35 days');
    RETURN receipt;
END $$;
COMMIT;
