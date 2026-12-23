-- CueWho release 1C. Deletion and export.
-- The service login (cue_service) still holds no DELETE on any table. Deletion is done by the two functions below,
-- which it may execute. Each removes only what the signed-in account owns, inside the caller's transaction, and
-- writes one row to a ledger that holds a receipt id, the kind, the opaque id and the time: no personal text.
-- The ledger is what lets a restored backup have later deletions applied again; rows leave after 35 days
-- (daily backups are kept for 7).
BEGIN;

CREATE TABLE cue.erasures (
    id uuid NOT NULL PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('person','fact','link','task','project','request','account')),
    record_id uuid NOT NULL,
    erased_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at timestamptz NOT NULL
);
CREATE INDEX erasures_ix1 ON cue.erasures (expires_at);
-- No policy and no grant: nobody reads or writes it except the two functions (and the database owner).
ALTER TABLE cue.erasures ENABLE ROW LEVEL SECURITY;
ALTER TABLE cue.erasures FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cue.erasures FROM PUBLIC;

-- One record of the signed-in account. Returns the receipt id, or NULL when that account owns no such row of that
-- kind (another member's id and a missing id are the same answer).
CREATE FUNCTION cue.erase_record(p_kind text, p_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    receipt uuid := pg_catalog.gen_random_uuid();
    removed integer;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    IF p_kind IS NULL OR p_kind NOT IN ('person','fact','link','task','project','request') THEN RAISE EXCEPTION 'cue: unknown kind'; END IF;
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
    ELSE
        DELETE FROM cue.requests WHERE owner_id = acct AND id = p_id;   -- with its needs, shortlist, drafts and review
    END IF;
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed = 0 THEN RETURN NULL; END IF;

    DELETE FROM cue.erasures WHERE expires_at < CURRENT_TIMESTAMP;
    INSERT INTO cue.erasures (id, kind, record_id, expires_at) VALUES (receipt, p_kind, p_id, CURRENT_TIMESTAMP + interval '35 days');
    RETURN receipt;
END $$;

-- The whole account: every row it owns, then the sign-in itself. One transaction: if the sign-in row cannot be
-- removed, nothing is.
CREATE FUNCTION cue.erase_account() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    receipt uuid := pg_catalog.gen_random_uuid();
    removed integer;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    DELETE FROM cue.accounts WHERE id = acct;
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed = 0 THEN RETURN NULL; END IF;
    -- The sign-in goes in the same transaction, or nothing does: if the table cannot be found, or the row is not
    -- removed (a rule or trigger that quietly keeps it), the whole deletion fails and the member is told so.
    IF pg_catalog.to_regclass('auth.users') IS NULL THEN RAISE EXCEPTION 'cue: sign-in table not found'; END IF;
    EXECUTE 'DELETE FROM auth.users WHERE id = $1' USING acct;
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed <> 1 THEN RAISE EXCEPTION 'cue: sign-in not removed'; END IF;
    DELETE FROM cue.erasures WHERE expires_at < CURRENT_TIMESTAMP;
    INSERT INTO cue.erasures (id, kind, record_id, expires_at) VALUES (receipt, 'account', acct, CURRENT_TIMESTAMP + interval '35 days');
    RETURN receipt;
END $$;

REVOKE ALL ON FUNCTION cue.erase_record(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION cue.erase_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cue.erase_record(text, uuid) TO cue_service;
GRANT EXECUTE ON FUNCTION cue.erase_account() TO cue_service;

-- An export ticket is redeemed once: the service may set consumed_at on its own receipt rows, and nothing else there.
GRANT UPDATE (consumed_at) ON cue.operations TO cue_service;
-- Nothing in the service reads the evidence table (found by the review of release 1B).
REVOKE SELECT ON cue.citations FROM cue_service;
COMMIT;
