-- CueWho repair 1 after the Stage 2 independent review (24 December 2026). Merge, undo and delete, corrected.
-- No table changes: three functions are replaced, each the same as before except where marked below.
--   cue.merge_people: carries the other contact's other cards across itself (it relied on the caller); keeps a
--     shortlist place, and its drafted message, when the route it used is taken out as a duplicate.
--   cue.undo_merge: gives the kept contact back the numbers and emails the merge dropped; leaves a number another
--     still-merged contact also had; puts each end of a route back on its own; restores a set-aside picture to an
--     emptied place; sends the other cards back; points a shortlist place back at its restored route.
--   cue.erase_record: deleting a person also removes any route note about them kept in a merge record.
-- cue.move_person_cards and cue.return_person_cards stay for the service version that still calls them; after this
-- migration they find nothing left to do.
BEGIN;

CREATE OR REPLACE FUNCTION cue.merge_people(p_keep uuid, p_gone uuid, p_keep_version bigint, p_gone_version bigint, p_details jsonb, p_points jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    mid uuid := pg_catalog.gen_random_uuid();
    receipt uuid := pg_catalog.gen_random_uuid();
    d jsonb := COALESCE(p_details, '{}'::jsonb);
    pts jsonb := COALESCE(p_points, '[]'::jsonb);
    k cue.people%ROWTYPE; g cue.people%ROWTYPE; a cue.people%ROWTYPE;
    k_points jsonb; g_points jsonb;
    moved_facts jsonb; moved_tasks jsonb; moved_events jsonb; moved_links jsonb; removed_links jsonb; moved_photos jsonb; moved_places jsonb; moved_place_links jsonb;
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
    -- The other contact's other cards come across too (below). A contact has its main card and at most five more.
    IF (SELECT pg_catalog.count(*) FROM cue.person_cards WHERE owner_id = acct AND person_id IN (p_keep, p_gone)) > 5 THEN RAISE EXCEPTION 'cue: too many cards'; END IF;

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
    -- A shortlist place that used a route about to be taken out as a duplicate would go with it, and so would any
    -- message drafted there. It is pointed at the kept contact's own matching route first, and the record says so.
    WITH re AS (UPDATE cue.recommendations c SET link_id = o.id
                  FROM cue.links l, cue.links o
                 WHERE c.owner_id = acct AND c.link_id = l.id AND l.owner_id = acct
                   AND l.id IN (SELECT (e->>'id')::uuid FROM pg_catalog.jsonb_array_elements(removed_links) e)
                   AND o.owner_id = acct AND o.id <> l.id AND o.relation = l.relation
                   AND o.id NOT IN (SELECT (e->>'id')::uuid FROM pg_catalog.jsonb_array_elements(removed_links) e)
                   AND o.via_id = CASE WHEN l.via_id = p_gone THEN p_keep ELSE l.via_id END
                   AND o.target_id = CASE WHEN l.target_id = p_gone THEN p_keep ELSE l.target_id END
                RETURNING c.id, l.id AS was)
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'link', was)), '[]'::jsonb) INTO moved_place_links FROM re;
    -- A route between the two contacts themselves has no equal to move to: a place that used it stays, with no route.
    WITH re AS (UPDATE cue.recommendations c SET link_id = NULL
                  FROM cue.links l
                 WHERE c.owner_id = acct AND c.link_id = l.id AND l.owner_id = acct
                   AND l.id IN (SELECT (e->>'id')::uuid FROM pg_catalog.jsonb_array_elements(removed_links) e)
                RETURNING c.id, l.id AS was)
    SELECT moved_place_links || COALESCE(jsonb_agg(jsonb_build_object('id', id, 'link', was)), '[]'::jsonb) INTO moved_place_links FROM re;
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
    -- Its other cards move to the kept contact first, marked with where they came from, so an undo can send them back.
    UPDATE cue.person_cards SET person_id = p_keep, came_from = p_gone, position = position + 100 WHERE owner_id = acct AND person_id = p_gone;
    DELETE FROM cue.people WHERE owner_id = acct AND id = p_gone;

    UPDATE cue.merges SET record = jsonb_build_object('gone', to_jsonb(g), 'keep', to_jsonb(k), 'after', to_jsonb(a), 'keepPoints', k_points, 'gonePoints', g_points,
        'facts', moved_facts, 'tasks', moved_tasks, 'events', moved_events, 'links', moved_links, 'removedLinks', removed_links, 'photos', moved_photos, 'places', moved_places, 'placeLinks', moved_place_links)
     WHERE owner_id = acct AND id = mid;
    DELETE FROM cue.erasures WHERE expires_at < CURRENT_TIMESTAMP;
    INSERT INTO cue.erasures (id, kind, record_id, expires_at) VALUES (receipt, 'merge', p_gone, CURRENT_TIMESTAMP + interval '35 days');
    RETURN jsonb_build_object('merge', mid, 'receipt', receipt);
END $$;

CREATE OR REPLACE FUNCTION cue.undo_merge(p_merge uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    receipt uuid := pg_catalog.gen_random_uuid();
    m cue.merges%ROWTYPE; r jsonb;
    g cue.people%ROWTYPE; b cue.people%ROWTYPE; a cue.people%ROWTYPE;
    kept jsonb;
    aside record;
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
    -- Its other cards, which crossed in the merge and are still on the kept contact, go back with it.
    UPDATE cue.person_cards SET person_id = m.gone_id, came_from = NULL, position = GREATEST(position - 100, 0) WHERE owner_id = acct AND person_id = m.keep_id AND came_from = m.gone_id;

    -- What came across goes back, if it is still there and still on the kept contact.
    UPDATE cue.facts SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(r->'facts') x);
    UPDATE cue.tasks SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(r->'tasks') x);
    UPDATE cue.events SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(r->'events') x);
    UPDATE cue.recommendations SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(COALESCE(r->'places', '[]'::jsonb)) x);
    -- A route that was pointed at the kept contact is pointed back at this one. Each end is put back on its own, so
    -- the answer is the same whichever of two merges is undone first.
    UPDATE cue.links l SET via_id = CASE WHEN e->>'via' = m.gone_id::text AND l.via_id = m.keep_id THEN m.gone_id ELSE l.via_id END,
                           target_id = CASE WHEN e->>'target' = m.gone_id::text AND l.target_id = m.keep_id THEN m.gone_id ELSE l.target_id END
      FROM pg_catalog.jsonb_array_elements(r->'links') e
     WHERE l.owner_id = acct AND l.id = (e->>'id')::uuid;
    -- The same route may since have been taken out by a later merge and be waiting in that merge's record: its ends
    -- are put right there, so that undo restores it correctly.
    UPDATE cue.merges o SET record = pg_catalog.jsonb_set(o.record, '{removedLinks}', (
        SELECT COALESCE(jsonb_agg(CASE WHEN x.e IS NULL THEN rl ELSE rl || jsonb_build_object(
                   'via_id', CASE WHEN x.e->>'via' = m.gone_id::text AND rl->>'via_id' = m.keep_id::text THEN to_jsonb(m.gone_id) ELSE rl->'via_id' END,
                   'target_id', CASE WHEN x.e->>'target' = m.gone_id::text AND rl->>'target_id' = m.keep_id::text THEN to_jsonb(m.gone_id) ELSE rl->'target_id' END) END), '[]'::jsonb)
          FROM pg_catalog.jsonb_array_elements(o.record->'removedLinks') rl
          LEFT JOIN LATERAL (SELECT e FROM pg_catalog.jsonb_array_elements(r->'links') e WHERE e->>'id' = rl->>'id' LIMIT 1) x ON true))
     WHERE o.owner_id = acct AND o.id <> m.id AND pg_catalog.jsonb_typeof(o.record->'removedLinks') = 'array'
       AND EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(o.record->'removedLinks') rl, pg_catalog.jsonb_array_elements(r->'links') e WHERE e->>'id' = rl->>'id');
    INSERT INTO cue.links (id, owner_id, via_id, target_id, relation, source_note, observed_on, active, version, created_at, updated_at)
    SELECT x.id, acct, x.via_id, x.target_id, x.relation, x.source_note, x.observed_on, x.active, x.version, x.created_at, CURRENT_TIMESTAMP
      FROM pg_catalog.jsonb_array_elements(r->'removedLinks') e, LATERAL jsonb_populate_record(NULL::cue.links, e) x
     WHERE EXISTS (SELECT 1 FROM cue.people p WHERE p.owner_id = acct AND p.id = x.via_id)
       AND EXISTS (SELECT 1 FROM cue.people p WHERE p.owner_id = acct AND p.id = x.target_id)
    ON CONFLICT DO NOTHING;
    -- A shortlist place the merge pointed at the kept contact's route goes back to the route it used, now restored.
    UPDATE cue.recommendations c SET link_id = (e->>'link')::uuid
      FROM pg_catalog.jsonb_array_elements(COALESCE(r->'placeLinks', '[]'::jsonb)) e
     WHERE c.owner_id = acct AND c.id = (e->>'id')::uuid
       AND EXISTS (SELECT 1 FROM cue.links l WHERE l.owner_id = acct AND l.id = (e->>'link')::uuid);
    UPDATE cue.photos SET person_id = m.gone_id, merge_id = NULL WHERE owner_id = acct AND merge_id = m.id;
    UPDATE cue.photos SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(r->'photos') x);
    -- If that leaves the kept contact without a picture in a place where a later merge set one aside, the newest of
    -- those takes the place, and that merge's record lists it as moved, so its own undo still sends it home.
    FOR aside IN SELECT DISTINCT ON (ph.kind, ph.side) ph.id, ph.merge_id FROM cue.photos ph JOIN cue.merges o ON o.owner_id = ph.owner_id AND o.id = ph.merge_id
              WHERE ph.owner_id = acct AND o.keep_id = m.keep_id AND o.id <> m.id
                AND NOT EXISTS (SELECT 1 FROM cue.photos x WHERE x.owner_id = acct AND x.person_id = m.keep_id AND x.kind = ph.kind AND x.side IS NOT DISTINCT FROM ph.side)
              ORDER BY ph.kind, ph.side, o.merged_at DESC, o.id
    LOOP
        UPDATE cue.photos SET person_id = m.keep_id, merge_id = NULL WHERE owner_id = acct AND id = aside.id;
        UPDATE cue.merges SET record = pg_catalog.jsonb_set(record, '{photos}', COALESCE(record->'photos', '[]'::jsonb) || to_jsonb(aside.id)) WHERE owner_id = acct AND id = aside.merge_id;
    END LOOP;

    -- Numbers and emails. The other contact gets its own back. The kept contact loses those that came only from
    -- the other contact, and keeps any added since. If its main one went, the one that was main before the merge is
    -- main again, or failing that the first.
    PERFORM cue.set_contact_points(m.gone_id, r->'gonePoints');
    WITH stay AS (
        -- what the kept contact has now, less what came only from the other contact; a value another contact still
        -- merged into this one also had is not taken away
        SELECT c.kind, c.value, c.label, c.whatsapp, c.is_main, c.position::integer AS position FROM cue.contact_points c
         WHERE c.owner_id = acct AND c.person_id = m.keep_id
           AND NOT (EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(r->'gonePoints') e WHERE e->>'kind' = c.kind AND e->>'value' = c.value)
                    AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(r->'keepPoints') e WHERE e->>'kind' = c.kind AND e->>'value' = c.value)
                    AND NOT EXISTS (SELECT 1 FROM cue.merges o, pg_catalog.jsonb_array_elements(o.record->'gonePoints') e
                                     WHERE o.owner_id = acct AND o.keep_id = m.keep_id AND o.id <> m.id AND e->>'kind' = c.kind AND e->>'value' = c.value))
        UNION ALL
        -- what the kept contact had before the merge and the merge dropped comes back, after what is there now; the one
        -- that was main first, so the limit below can never leave it out
        SELECT e->>'kind', e->>'value', e->>'label', COALESCE(e->'whatsapp' = 'true'::jsonb, false), false, 1000 + CASE WHEN e->'main' = 'true'::jsonb THEN 0 ELSE ord::integer END
          FROM pg_catalog.jsonb_array_elements(r->'keepPoints') WITH ORDINALITY AS t(e, ord)
         WHERE NOT EXISTS (SELECT 1 FROM cue.contact_points c WHERE c.owner_id = acct AND c.person_id = m.keep_id AND c.kind = e->>'kind' AND c.value = e->>'value')),
    pick AS (
        SELECT s.*, bool_or(s.is_main) OVER (PARTITION BY s.kind) AS has_main, row_number() OVER (PARTITION BY s.kind ORDER BY s.position) AS rn,
               (SELECT e->>'value' FROM pg_catalog.jsonb_array_elements(r->'keepPoints') e WHERE e->>'kind' = s.kind AND e->'main' = 'true'::jsonb LIMIT 1) AS was_main
          FROM stay s),
    fin AS (
        SELECT p.*, CASE WHEN p.has_main THEN p.is_main WHEN bool_or(p.value = p.was_main) OVER (PARTITION BY p.kind) THEN p.value = p.was_main ELSE p.rn = 1 END AS main FROM pick p)
    SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'value', value, 'label', label, 'whatsapp', whatsapp, 'main', main) ORDER BY position), '[]'::jsonb) INTO kept FROM fin WHERE rn <= CASE kind WHEN 'phone' THEN 6 ELSE 4 END;
    PERFORM cue.set_contact_points(m.keep_id, kept);
    -- A later merge into the same kept contact recorded, as the kept contact's own, what this merge had brought.
    -- That is no longer so: its record is put right, so its own undo neither leaves nor hands back such a value.
    UPDATE cue.merges o SET record = pg_catalog.jsonb_set(o.record, '{keepPoints}', COALESCE((
        SELECT pg_catalog.jsonb_agg(e) FROM pg_catalog.jsonb_array_elements(o.record->'keepPoints') e
         WHERE NOT (EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(r->'gonePoints') x WHERE x->>'kind' = e->>'kind' AND x->>'value' = e->>'value')
                    AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(r->'keepPoints') x WHERE x->>'kind' = e->>'kind' AND x->>'value' = e->>'value'))), '[]'::jsonb))
     WHERE o.owner_id = acct AND o.keep_id = m.keep_id AND o.id <> m.id AND o.merged_at > m.merged_at
       AND pg_catalog.jsonb_typeof(o.record->'keepPoints') = 'array';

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
        -- A route to or from them that a merge took out is still in that merge's record, with its note: it goes too.
        UPDATE cue.merges o SET record = pg_catalog.jsonb_set(o.record, '{removedLinks}', COALESCE((SELECT pg_catalog.jsonb_agg(e) FROM pg_catalog.jsonb_array_elements(o.record->'removedLinks') e
               WHERE e->>'via_id' IS DISTINCT FROM p_id::text AND e->>'target_id' IS DISTINCT FROM p_id::text), '[]'::jsonb))
         WHERE o.owner_id = acct AND pg_catalog.jsonb_typeof(o.record->'removedLinks') = 'array'
           AND EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(o.record->'removedLinks') e WHERE e->>'via_id' = p_id::text OR e->>'target_id' = p_id::text);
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
