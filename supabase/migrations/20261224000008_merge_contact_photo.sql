-- CueWho release 2D.2. Two saved contacts can be put together into one, and for 30 days put back; and a person can
-- have one small square photo.
-- A merge is one call to cue.merge_people and an undo is one call to cue.undo_merge, so each either completes or
-- changes nothing. cue.merges holds, for those 30 days, what an undo needs: the two contacts' details as they were
-- and which items moved. The service login can read that table and run the functions; it cannot write the table.
-- Where both contacts had a picture in the same place, the kept contact's stays and the other's is set aside: it
-- belongs to the merge record, is shown nowhere, and is deleted with the record.
BEGIN;

CREATE TABLE cue.merges (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES cue.accounts(id) ON DELETE CASCADE,
    keep_id uuid NOT NULL,
    gone_id uuid NOT NULL,
    gone_name text NOT NULL,
    merged_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at timestamptz NOT NULL,
    record jsonb NOT NULL,
    UNIQUE (owner_id,id),
    -- Deleting the kept contact deletes the record, and with it anything set aside.
    FOREIGN KEY (owner_id,keep_id) REFERENCES cue.people(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX merges_ix1 ON cue.merges (owner_id,keep_id);
ALTER TABLE cue.merges ENABLE ROW LEVEL SECURITY;
ALTER TABLE cue.merges FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_merges ON cue.merges USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
REVOKE ALL ON cue.merges FROM PUBLIC;
GRANT SELECT ON cue.merges TO cue_service;

-- The contact photo is a third kind of photo. A photo set aside by a merge belongs to the merge, not to a person.
ALTER TABLE cue.photos ADD COLUMN merge_id uuid;
ALTER TABLE cue.photos ADD CONSTRAINT photos_merge FOREIGN KEY (owner_id,merge_id) REFERENCES cue.merges(owner_id,id) ON DELETE CASCADE;
ALTER TABLE cue.photos DROP CONSTRAINT photos_kind_check;
ALTER TABLE cue.photos ADD CONSTRAINT photos_kind_check CHECK (kind IN ('selfie','card','contact'));
ALTER TABLE cue.photos DROP CONSTRAINT photos_belongs;
ALTER TABLE cue.photos ADD CONSTRAINT photos_belongs CHECK (
    (kind = 'selfie' AND meeting_id IS NOT NULL AND person_id IS NULL AND side IS NULL AND merge_id IS NULL) OR
    (kind = 'card' AND meeting_id IS NULL AND side IS NOT NULL AND side IN (1,2) AND (person_id IS NULL) <> (merge_id IS NULL)) OR
    (kind = 'contact' AND meeting_id IS NULL AND side IS NULL AND (person_id IS NULL) <> (merge_id IS NULL)));
ALTER TABLE cue.photos DROP CONSTRAINT photos_limits;
ALTER TABLE cue.photos ADD CONSTRAINT photos_limits CHECK (
    (kind = 'selfie' AND bytes <= 307200 AND width BETWEEN 200 AND 1280 AND height BETWEEN 200 AND 1280) OR
    (kind = 'card' AND bytes <= 122880 AND width BETWEEN 120 AND 800 AND height BETWEEN 120 AND 800) OR
    (kind = 'contact' AND bytes <= 61440 AND width BETWEEN 120 AND 480 AND height = width));
CREATE UNIQUE INDEX photos_one_contact ON cue.photos (owner_id,person_id) WHERE kind = 'contact';
CREATE INDEX photos_ix_merge ON cue.photos (owner_id,merge_id) WHERE merge_id IS NOT NULL;

ALTER TABLE cue.erasures DROP CONSTRAINT erasures_kind_check;
ALTER TABLE cue.erasures ADD CONSTRAINT erasures_kind_check CHECK (kind IN ('person','fact','link','task','project','request','account','meeting','photo','merge','unmerge'));

-- Removes the calling member's merge records that are past their 30 days, with anything set aside under them.
CREATE FUNCTION cue.purge_merges() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    DELETE FROM cue.merges WHERE owner_id = acct AND expires_at < CURRENT_TIMESTAMP;
END $$;

-- Puts p_gone into p_keep. p_details holds the kept contact's details as the member chose them (column names);
-- p_points is the kept contact's numbers and emails, in the form cue.set_contact_points takes. Each version must be
-- the one the member was looking at. Returns the merge id and a receipt id.
CREATE FUNCTION cue.merge_people(p_keep uuid, p_gone uuid, p_keep_version bigint, p_gone_version bigint, p_details jsonb, p_points jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    mid uuid := pg_catalog.gen_random_uuid();
    receipt uuid := pg_catalog.gen_random_uuid();
    d jsonb := COALESCE(p_details, '{}'::jsonb);
    pts jsonb := COALESCE(p_points, '[]'::jsonb);
    k cue.people%ROWTYPE; g cue.people%ROWTYPE; a cue.people%ROWTYPE;
    k_points jsonb; g_points jsonb;
    moved_facts jsonb; moved_tasks jsonb; moved_events jsonb; moved_links jsonb; removed_links jsonb; moved_photos jsonb; moved_places jsonb;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    IF p_keep IS NULL OR p_gone IS NULL OR p_keep = p_gone THEN RAISE EXCEPTION 'cue: two different people are needed'; END IF;
    IF pg_catalog.jsonb_typeof(d) <> 'object' OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(d) key
        WHERE key NOT IN ('display_name','organisation','role_title','city','relationship','met_at','website','work_address','tie')) THEN RAISE EXCEPTION 'cue: unknown detail'; END IF;
    PERFORM 1 FROM cue.people WHERE owner_id = acct AND id IN (p_keep, p_gone) ORDER BY id FOR UPDATE;
    SELECT * INTO k FROM cue.people WHERE owner_id = acct AND id = p_keep;
    IF NOT FOUND THEN RAISE EXCEPTION 'cue: no such person'; END IF;
    SELECT * INTO g FROM cue.people WHERE owner_id = acct AND id = p_gone;
    IF NOT FOUND THEN RAISE EXCEPTION 'cue: no such person'; END IF;
    IF k.version IS DISTINCT FROM p_keep_version OR g.version IS DISTINCT FROM p_gone_version THEN RAISE EXCEPTION 'cue: changed'; END IF;

    DELETE FROM cue.merges WHERE owner_id = acct AND expires_at < CURRENT_TIMESTAMP;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'value', value, 'label', label, 'whatsapp', whatsapp, 'main', is_main) ORDER BY position), '[]'::jsonb)
      INTO k_points FROM cue.contact_points WHERE owner_id = acct AND person_id = p_keep;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'value', value, 'label', label, 'whatsapp', whatsapp, 'main', is_main) ORDER BY position), '[]'::jsonb)
      INTO g_points FROM cue.contact_points WHERE owner_id = acct AND person_id = p_gone;
    INSERT INTO cue.merges (id, owner_id, keep_id, gone_id, gone_name, merged_at, expires_at, record)
    VALUES (mid, acct, p_keep, p_gone, g.display_name, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + interval '30 days', '{}'::jsonb);

    -- Shortlists that named the contact that goes, were to introduce them, or used a route through them, are out of
    -- date; their id leaves every question's dismissed, unaided and focus lists. This is what a deletion does.
    UPDATE cue.requests r SET status = 'stale'
     WHERE r.owner_id = acct AND r.status <> 'stale' AND EXISTS (
           SELECT 1 FROM cue.recommendations c
            WHERE c.owner_id = acct AND c.request_id = r.id
              AND (c.person_id = p_gone OR c.basis->>'target' = p_gone::text
                   OR c.link_id IN (SELECT l.id FROM cue.links l WHERE l.owner_id = acct AND (l.via_id = p_gone OR l.target_id = p_gone))));
    UPDATE cue.requests r SET
           status = CASE WHEN r.filters->>'focus' = p_gone::text THEN 'stale' ELSE r.status END,
           filters = pg_catalog.jsonb_set(pg_catalog.jsonb_set(
               CASE WHEN r.filters->>'focus' = p_gone::text THEN pg_catalog.jsonb_set(r.filters, '{focus}', '""'::jsonb) ELSE r.filters END,
               '{omit}', COALESCE((SELECT pg_catalog.jsonb_agg(x) FROM pg_catalog.jsonb_array_elements(COALESCE(r.filters->'omit', '[]'::jsonb)) x WHERE x <> pg_catalog.to_jsonb(p_gone::text)), '[]'::jsonb)),
               '{unaided}', COALESCE((SELECT pg_catalog.jsonb_agg(x) FROM pg_catalog.jsonb_array_elements(COALESCE(r.filters->'unaided', '[]'::jsonb)) x WHERE x <> pg_catalog.to_jsonb(p_gone::text)), '[]'::jsonb))
     WHERE r.owner_id = acct AND pg_catalog.strpos(r.filters::text, p_gone::text) > 0;

    -- A place on a shortlist carries any message the member drafted to that person. Those shortlists are out of
    -- date now, but the drafts are the member's words: the place moves to the kept contact, unless the kept contact
    -- is on the same shortlist already, in which case the kept contact's own place stands.
    WITH m AS (UPDATE cue.recommendations c SET person_id = p_keep
                WHERE c.owner_id = acct AND c.person_id = p_gone
                  AND NOT EXISTS (SELECT 1 FROM cue.recommendations o WHERE o.owner_id = acct AND o.request_id = c.request_id AND o.person_id = p_keep)
               RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]'::jsonb) INTO moved_places FROM m;

    -- Notes and details, follow-ups, and history (a meeting and its selfie follow their history line).
    WITH m AS (UPDATE cue.facts SET person_id = p_keep WHERE owner_id = acct AND person_id = p_gone RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]'::jsonb) INTO moved_facts FROM m;
    WITH m AS (UPDATE cue.tasks SET person_id = p_keep WHERE owner_id = acct AND person_id = p_gone RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]'::jsonb) INTO moved_tasks FROM m;
    WITH m AS (UPDATE cue.events SET person_id = p_keep WHERE owner_id = acct AND person_id = p_gone RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]'::jsonb) INTO moved_events FROM m;

    -- Routes. One that would run from the kept contact to itself, or that the kept contact already has, is taken
    -- out and kept in the record; the rest are pointed at the kept contact.
    SELECT COALESCE(jsonb_agg(to_jsonb(l)), '[]'::jsonb) INTO removed_links FROM cue.links l
     WHERE l.owner_id = acct AND (l.via_id = p_gone OR l.target_id = p_gone)
       AND ((l.via_id IN (p_keep, p_gone) AND l.target_id IN (p_keep, p_gone))
            OR EXISTS (SELECT 1 FROM cue.links o WHERE o.owner_id = acct AND o.id <> l.id AND o.relation = l.relation
                          AND o.via_id = CASE WHEN l.via_id = p_gone THEN p_keep ELSE l.via_id END
                          AND o.target_id = CASE WHEN l.target_id = p_gone THEN p_keep ELSE l.target_id END));
    DELETE FROM cue.links WHERE owner_id = acct AND id IN (SELECT (e->>'id')::uuid FROM pg_catalog.jsonb_array_elements(removed_links) e);
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'via', via_id, 'target', target_id)), '[]'::jsonb) INTO moved_links
      FROM cue.links WHERE owner_id = acct AND (via_id = p_gone OR target_id = p_gone);
    UPDATE cue.links SET via_id = CASE WHEN via_id = p_gone THEN p_keep ELSE via_id END, target_id = CASE WHEN target_id = p_gone THEN p_keep ELSE target_id END
     WHERE owner_id = acct AND (via_id = p_gone OR target_id = p_gone);

    -- Pictures. One in a place the kept contact already fills is set aside; any other moves across.
    UPDATE cue.photos ph SET person_id = NULL, merge_id = mid
     WHERE ph.owner_id = acct AND ph.person_id = p_gone
       AND EXISTS (SELECT 1 FROM cue.photos o WHERE o.owner_id = acct AND o.person_id = p_keep AND o.kind = ph.kind AND o.side IS NOT DISTINCT FROM ph.side);
    WITH m AS (UPDATE cue.photos SET person_id = p_keep WHERE owner_id = acct AND person_id = p_gone RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]'::jsonb) INTO moved_photos FROM m;

    -- The kept contact's details, numbers and emails, as the member chose them. "Do not contact" is never lost.
    PERFORM cue.set_contact_points(p_keep, pts);
    UPDATE cue.people SET
        display_name = CASE WHEN d ? 'display_name' THEN d->>'display_name' ELSE display_name END,
        organisation = CASE WHEN d ? 'organisation' THEN d->>'organisation' ELSE organisation END,
        role_title = CASE WHEN d ? 'role_title' THEN d->>'role_title' ELSE role_title END,
        city = CASE WHEN d ? 'city' THEN d->>'city' ELSE city END,
        relationship = CASE WHEN d ? 'relationship' THEN d->>'relationship' ELSE relationship END,
        met_at = CASE WHEN d ? 'met_at' THEN d->>'met_at' ELSE met_at END,
        website = CASE WHEN d ? 'website' THEN d->>'website' ELSE website END,
        work_address = CASE WHEN d ? 'work_address' THEN d->>'work_address' ELSE work_address END,
        tie = CASE WHEN d ? 'tie' THEN (d->>'tie')::smallint ELSE tie END,
        state = CASE WHEN g.state = 'blocked' THEN 'blocked' ELSE state END,
        phone_e164 = (SELECT e->>'value' FROM pg_catalog.jsonb_array_elements(pts) e WHERE e->>'kind' = 'phone' AND e->'main' = 'true'::jsonb LIMIT 1),
        email = (SELECT e->>'value' FROM pg_catalog.jsonb_array_elements(pts) e WHERE e->>'kind' = 'email' AND e->'main' = 'true'::jsonb LIMIT 1)
     WHERE owner_id = acct AND id = p_keep;
    SELECT * INTO a FROM cue.people WHERE owner_id = acct AND id = p_keep;

    -- The other contact goes. Its numbers and emails go with it (they are in the record), and so does any earlier
    -- merge into it, which from here on cannot be undone.
    DELETE FROM cue.people WHERE owner_id = acct AND id = p_gone;

    UPDATE cue.merges SET record = jsonb_build_object('gone', to_jsonb(g), 'keep', to_jsonb(k), 'after', to_jsonb(a), 'keepPoints', k_points, 'gonePoints', g_points,
        'facts', moved_facts, 'tasks', moved_tasks, 'events', moved_events, 'links', moved_links, 'removedLinks', removed_links, 'photos', moved_photos, 'places', moved_places)
     WHERE owner_id = acct AND id = mid;
    DELETE FROM cue.erasures WHERE expires_at < CURRENT_TIMESTAMP;
    INSERT INTO cue.erasures (id, kind, record_id, expires_at) VALUES (receipt, 'merge', p_gone, CURRENT_TIMESTAMP + interval '35 days');
    RETURN jsonb_build_object('merge', mid, 'receipt', receipt);
END $$;

-- Undoes one merge of the calling member's, within its 30 days. The other contact comes back as it was, with what
-- came from it; what was added to the kept contact since stays there. A detail of the kept contact goes back to
-- what it was before the merge only where it still reads as the merge left it. Returns NULL when there is no such
-- merge to undo (another member's, an unknown id and one past its 30 days are the same answer).
CREATE FUNCTION cue.undo_merge(p_merge uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    receipt uuid := pg_catalog.gen_random_uuid();
    m cue.merges%ROWTYPE; r jsonb;
    g cue.people%ROWTYPE; b cue.people%ROWTYPE; a cue.people%ROWTYPE;
    kept jsonb;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    SELECT * INTO m FROM cue.merges WHERE owner_id = acct AND id = p_merge AND expires_at > CURRENT_TIMESTAMP FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    PERFORM 1 FROM cue.people WHERE owner_id = acct AND id = m.keep_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM cue.people WHERE id = m.gone_id) THEN RAISE EXCEPTION 'cue: that contact is already there'; END IF;
    r := m.record;
    g := jsonb_populate_record(NULL::cue.people, r->'gone'); b := jsonb_populate_record(NULL::cue.people, r->'keep'); a := jsonb_populate_record(NULL::cue.people, r->'after');

    INSERT INTO cue.people (id, owner_id, display_name, organisation, role_title, city, email, phone_e164, relationship, tie, met_at, notice_ref, state, website, work_address, source, version, created_at, updated_at)
    VALUES (m.gone_id, acct, g.display_name, g.organisation, g.role_title, g.city, g.email, g.phone_e164, g.relationship, g.tie, g.met_at, g.notice_ref, g.state, g.website, g.work_address, g.source, g.version + 1, g.created_at, CURRENT_TIMESTAMP);

    -- What came across goes back, if it is still there and still on the kept contact.
    UPDATE cue.facts SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(r->'facts') x);
    UPDATE cue.tasks SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(r->'tasks') x);
    UPDATE cue.events SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(r->'events') x);
    UPDATE cue.recommendations SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(COALESCE(r->'places', '[]'::jsonb)) x);
    UPDATE cue.links l SET via_id = (e->>'via')::uuid, target_id = (e->>'target')::uuid
      FROM pg_catalog.jsonb_array_elements(r->'links') e
     WHERE l.owner_id = acct AND l.id = (e->>'id')::uuid
       AND EXISTS (SELECT 1 FROM cue.people p WHERE p.owner_id = acct AND p.id = (e->>'via')::uuid)
       AND EXISTS (SELECT 1 FROM cue.people p WHERE p.owner_id = acct AND p.id = (e->>'target')::uuid);
    INSERT INTO cue.links (id, owner_id, via_id, target_id, relation, source_note, observed_on, active, version, created_at, updated_at)
    SELECT x.id, acct, x.via_id, x.target_id, x.relation, x.source_note, x.observed_on, x.active, x.version, x.created_at, CURRENT_TIMESTAMP
      FROM pg_catalog.jsonb_array_elements(r->'removedLinks') e, LATERAL jsonb_populate_record(NULL::cue.links, e) x
     WHERE EXISTS (SELECT 1 FROM cue.people p WHERE p.owner_id = acct AND p.id = x.via_id)
       AND EXISTS (SELECT 1 FROM cue.people p WHERE p.owner_id = acct AND p.id = x.target_id)
    ON CONFLICT DO NOTHING;
    UPDATE cue.photos SET person_id = m.gone_id, merge_id = NULL WHERE owner_id = acct AND merge_id = m.id;
    UPDATE cue.photos SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(r->'photos') x);

    -- Numbers and emails. The other contact gets its own back. The kept contact loses those that came only from
    -- the other contact, and keeps any added since. If its main one went, the one that was main before the merge is
    -- main again, or failing that the first.
    PERFORM cue.set_contact_points(m.gone_id, r->'gonePoints');
    WITH stay AS (
        SELECT c.kind, c.value, c.label, c.whatsapp, c.is_main, c.position FROM cue.contact_points c
         WHERE c.owner_id = acct AND c.person_id = m.keep_id
           AND NOT (EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(r->'gonePoints') e WHERE e->>'kind' = c.kind AND e->>'value' = c.value)
                    AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(r->'keepPoints') e WHERE e->>'kind' = c.kind AND e->>'value' = c.value))),
    pick AS (
        SELECT s.*, bool_or(s.is_main) OVER (PARTITION BY s.kind) AS has_main, row_number() OVER (PARTITION BY s.kind ORDER BY s.position) AS rn,
               (SELECT e->>'value' FROM pg_catalog.jsonb_array_elements(r->'keepPoints') e WHERE e->>'kind' = s.kind AND e->'main' = 'true'::jsonb LIMIT 1) AS was_main
          FROM stay s),
    fin AS (
        SELECT p.*, CASE WHEN p.has_main THEN p.is_main WHEN bool_or(p.value = p.was_main) OVER (PARTITION BY p.kind) THEN p.value = p.was_main ELSE p.rn = 1 END AS main FROM pick p)
    SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'value', value, 'label', label, 'whatsapp', whatsapp, 'main', main) ORDER BY position), '[]'::jsonb) INTO kept FROM fin;
    PERFORM cue.set_contact_points(m.keep_id, kept);

    UPDATE cue.people p SET
        display_name = CASE WHEN p.display_name IS NOT DISTINCT FROM a.display_name THEN b.display_name ELSE p.display_name END,
        organisation = CASE WHEN p.organisation IS NOT DISTINCT FROM a.organisation THEN b.organisation ELSE p.organisation END,
        role_title = CASE WHEN p.role_title IS NOT DISTINCT FROM a.role_title THEN b.role_title ELSE p.role_title END,
        city = CASE WHEN p.city IS NOT DISTINCT FROM a.city THEN b.city ELSE p.city END,
        relationship = CASE WHEN p.relationship IS NOT DISTINCT FROM a.relationship THEN b.relationship ELSE p.relationship END,
        met_at = CASE WHEN p.met_at IS NOT DISTINCT FROM a.met_at THEN b.met_at ELSE p.met_at END,
        website = CASE WHEN p.website IS NOT DISTINCT FROM a.website THEN b.website ELSE p.website END,
        work_address = CASE WHEN p.work_address IS NOT DISTINCT FROM a.work_address THEN b.work_address ELSE p.work_address END,
        tie = CASE WHEN p.tie IS NOT DISTINCT FROM a.tie THEN b.tie ELSE p.tie END,
        state = CASE WHEN p.state IS NOT DISTINCT FROM a.state THEN b.state ELSE p.state END,
        phone_e164 = (SELECT e->>'value' FROM pg_catalog.jsonb_array_elements(kept) e WHERE e->>'kind' = 'phone' AND e->'main' = 'true'::jsonb LIMIT 1),
        email = (SELECT e->>'value' FROM pg_catalog.jsonb_array_elements(kept) e WHERE e->>'kind' = 'email' AND e->'main' = 'true'::jsonb LIMIT 1)
     WHERE p.owner_id = acct AND p.id = m.keep_id;

    -- Shortlists that named either contact rested on details that have just moved: they are out of date.
    UPDATE cue.requests q SET status = 'stale'
     WHERE q.owner_id = acct AND q.status <> 'stale' AND EXISTS (
           SELECT 1 FROM cue.recommendations c
            WHERE c.owner_id = acct AND c.request_id = q.id
              AND (c.person_id = m.keep_id OR c.basis->>'target' = m.keep_id::text
                   OR c.link_id IN (SELECT l.id FROM cue.links l WHERE l.owner_id = acct AND (l.via_id IN (m.keep_id, m.gone_id) OR l.target_id IN (m.keep_id, m.gone_id)))));

    DELETE FROM cue.merges WHERE owner_id = acct AND id = m.id;
    DELETE FROM cue.erasures WHERE expires_at < CURRENT_TIMESTAMP;
    INSERT INTO cue.erasures (id, kind, record_id, expires_at) VALUES (receipt, 'unmerge', m.gone_id, CURRENT_TIMESTAMP + interval '35 days');
    RETURN jsonb_build_object('keep', m.keep_id, 'gone', m.gone_id, 'receipt', receipt);
END $$;

REVOKE ALL ON FUNCTION cue.purge_merges() FROM PUBLIC;
REVOKE ALL ON FUNCTION cue.merge_people(uuid, uuid, bigint, bigint, jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION cue.undo_merge(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cue.purge_merges() TO cue_service;
GRANT EXECUTE ON FUNCTION cue.merge_people(uuid, uuid, bigint, bigint, jsonb, jsonb) TO cue_service;
GRANT EXECUTE ON FUNCTION cue.undo_merge(uuid) TO cue_service;
COMMIT;
