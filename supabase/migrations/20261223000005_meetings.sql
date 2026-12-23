-- CueWho release 2A. The card and the meeting. No uploads: nothing here stores a picture.
-- A meeting is a `met` history line (cue.events) plus one row here with the same id, holding the event, the place
-- and a private note. The date and the person stay on the history line, so matching and history are unchanged.
-- The service login gets SELECT, INSERT and UPDATE on the new table and, as before, no DELETE on anything.
BEGIN;

ALTER TABLE cue.people
    ADD COLUMN website text CHECK (website IS NULL OR length(website) <= 240),
    ADD COLUMN work_address text CHECK (work_address IS NULL OR length(work_address) <= 240),
    -- How the person first came in. Shown to the member; never read by matching.
    ADD COLUMN source text NOT NULL DEFAULT 'typed' CHECK (source IN ('typed','card','phone','file'));

CREATE TABLE cue.meetings (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES cue.accounts(id) ON DELETE CASCADE,
    event text CHECK (event IS NULL OR length(event) <= 160),
    venue text CHECK (venue IS NULL OR length(venue) <= 140),
    note text CHECK (note IS NULL OR length(note) <= 800),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    FOREIGN KEY (owner_id,id) REFERENCES cue.events(owner_id,id) ON DELETE CASCADE
);
ALTER TABLE cue.meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE cue.meetings FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_meetings ON cue.meetings USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_meetings BEFORE UPDATE ON cue.meetings FOR EACH ROW EXECUTE FUNCTION cue.bump_version();
REVOKE ALL ON cue.meetings FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON cue.meetings TO cue_service;

-- The deletion ledger and function learn one more kind. The function is release 1C's with the meeting branch added.
ALTER TABLE cue.erasures DROP CONSTRAINT erasures_kind_check;
ALTER TABLE cue.erasures ADD CONSTRAINT erasures_kind_check CHECK (kind IN ('person','fact','link','task','project','request','account','meeting'));

CREATE OR REPLACE FUNCTION cue.erase_record(p_kind text, p_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    receipt uuid := pg_catalog.gen_random_uuid();
    removed integer;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    IF p_kind IS NULL OR p_kind NOT IN ('person','fact','link','task','project','request','meeting') THEN RAISE EXCEPTION 'cue: unknown kind'; END IF;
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
