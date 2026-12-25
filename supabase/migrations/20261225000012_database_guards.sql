-- CueWho repair 5, first batch (after the Stage 2 independent review, 25 December 2026): the database's own guards.
-- Each was a minor finding: a rule the service kept and the database did not.
--   1. A contact's other card: one number or one email in each entry, and no empty entry.
--   2. A member's own card: the list of switched-off lines cannot be longer than the lines there are.
--   3. A photo is refused by the database itself for an account with photos switched off, and the service login cannot
--      file one under a merge (only a merge sets a picture aside).
--   4. The three replace-all functions hold their contact or account while they work.
--   5. cue.expire_old(): merge records past their thirty days (and any picture they set aside) and ledger rows past
--      their time are cleared by one call. Where the server has a scheduler (pg_cron), it is run once a day.
--   6. "Do not contact" set after a merge holds for both contacts when the merge is undone.
BEGIN;

ALTER TABLE cue.person_cards
    ADD CONSTRAINT person_cards_phones_each CHECK (array_position(phones, NULL) IS NULL AND array_position(phones, '') IS NULL AND array_to_string(phones, '') !~ '[[:space:]]'),
    ADD CONSTRAINT person_cards_emails_each CHECK (array_position(emails, NULL) IS NULL AND array_position(emails, '') IS NULL AND array_to_string(emails, '') !~ '[[:space:]]' AND length(array_to_string(emails, '')) <= 1016);
ALTER TABLE cue.own_cards ADD CONSTRAINT own_cards_hidden_few CHECK (cardinality(hidden) <= 7);

-- A photo row may be written by the service only for its own account, only while that account has photos switched
-- on, and never under a merge. The merge and undo functions run as the owner and are not held by this.
DROP POLICY scope_photos ON cue.photos;
CREATE POLICY scope_photos ON cue.photos
    USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid)
    WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid AND merge_id IS NULL
                AND EXISTS (SELECT 1 FROM cue.accounts a WHERE a.id = owner_id AND a.photos));

CREATE OR REPLACE FUNCTION cue.set_contact_points(p_person uuid, p_points jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    phones integer; emails integer; main_phones integer; main_emails integer;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    PERFORM 1 FROM cue.people WHERE owner_id = acct AND id = p_person FOR UPDATE;   -- held until this is done: two at once cannot cross
    IF NOT FOUND THEN RAISE EXCEPTION 'cue: no such person'; END IF;
    IF p_points IS NULL OR pg_catalog.jsonb_typeof(p_points) <> 'array' THEN RAISE EXCEPTION 'cue: contact points must be a list'; END IF;
    SELECT count(*) FILTER (WHERE e->>'kind' = 'phone'), count(*) FILTER (WHERE e->>'kind' = 'email'),
           count(*) FILTER (WHERE e->>'kind' = 'phone' AND e->'main' = 'true'::jsonb), count(*) FILTER (WHERE e->>'kind' = 'email' AND e->'main' = 'true'::jsonb)
      INTO phones, emails, main_phones, main_emails FROM pg_catalog.jsonb_array_elements(p_points) e;
    IF phones > 6 OR emails > 4 THEN RAISE EXCEPTION 'cue: too many contact points'; END IF;
    IF (phones > 0 AND main_phones <> 1) OR (emails > 0 AND main_emails <> 1) THEN RAISE EXCEPTION 'cue: one main contact point of each kind'; END IF;
    DELETE FROM cue.contact_points WHERE owner_id = acct AND person_id = p_person;
    INSERT INTO cue.contact_points (id, owner_id, person_id, kind, value, label, whatsapp, is_main, position)
    SELECT pg_catalog.gen_random_uuid(), acct, p_person, e->>'kind', e->>'value', e->>'label',
           COALESCE(e->'whatsapp' = 'true'::jsonb, false), COALESCE(e->'main' = 'true'::jsonb, false), ord::smallint
      FROM pg_catalog.jsonb_array_elements(p_points) WITH ORDINALITY AS t(e, ord);
END $$;

CREATE OR REPLACE FUNCTION cue.set_person_cards(p_person uuid, p_cards jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    had jsonb;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    PERFORM 1 FROM cue.people WHERE owner_id = acct AND id = p_person FOR UPDATE;   -- held until this is done: two at once cannot cross
    IF NOT FOUND THEN RAISE EXCEPTION 'cue: no such person'; END IF;
    IF p_cards IS NULL OR pg_catalog.jsonb_typeof(p_cards) <> 'array' THEN RAISE EXCEPTION 'cue: cards must be a list'; END IF;
    IF pg_catalog.jsonb_array_length(p_cards) > 5 THEN RAISE EXCEPTION 'cue: too many cards'; END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_cards) e WHERE pg_catalog.jsonb_typeof(e) <> 'object') THEN RAISE EXCEPTION 'cue: each card must be a set of details'; END IF;
    SELECT COALESCE(pg_catalog.jsonb_object_agg(id::text, pg_catalog.jsonb_build_object('at', created_at, 'from', came_from)), '{}'::jsonb) INTO had
      FROM cue.person_cards WHERE owner_id = acct AND person_id = p_person;
    DELETE FROM cue.person_cards WHERE owner_id = acct AND person_id = p_person;
    INSERT INTO cue.person_cards (id, owner_id, person_id, position, role_title, organisation, website, work_address, city, phones, emails, came_from, created_at)
    SELECT CASE WHEN had ? pg_catalog.lower(e->>'id') THEN pg_catalog.lower(e->>'id')::uuid ELSE pg_catalog.gen_random_uuid() END,
           acct, p_person, ord::smallint, NULLIF(e->>'roleTitle', ''), NULLIF(e->>'organisation', ''), NULLIF(e->>'website', ''), NULLIF(e->>'workAddress', ''), NULLIF(e->>'city', ''),
           ARRAY(SELECT pg_catalog.jsonb_array_elements_text(COALESCE(e->'phones', '[]'::jsonb))), ARRAY(SELECT pg_catalog.jsonb_array_elements_text(COALESCE(e->'emails', '[]'::jsonb))),
           (had->pg_catalog.lower(e->>'id')->>'from')::uuid, COALESCE((had->pg_catalog.lower(e->>'id')->>'at')::timestamptz, CURRENT_TIMESTAMP)
      FROM pg_catalog.jsonb_array_elements(p_cards) WITH ORDINALITY AS t(e, ord);
END $$;

CREATE OR REPLACE FUNCTION cue.set_own_cards(p_cards jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    had jsonb;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    PERFORM 1 FROM cue.accounts WHERE id = acct FOR UPDATE;   -- held until this is done: two at once cannot cross
    IF NOT FOUND THEN RAISE EXCEPTION 'cue: no account'; END IF;
    IF p_cards IS NULL OR pg_catalog.jsonb_typeof(p_cards) <> 'array' THEN RAISE EXCEPTION 'cue: cards must be a list'; END IF;
    IF pg_catalog.jsonb_array_length(p_cards) > 6 THEN RAISE EXCEPTION 'cue: too many cards'; END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_cards) e WHERE pg_catalog.jsonb_typeof(e) <> 'object') THEN RAISE EXCEPTION 'cue: each card must be a set of details'; END IF;
    SELECT COALESCE(pg_catalog.jsonb_object_agg(id::text, created_at), '{}'::jsonb) INTO had FROM cue.own_cards WHERE owner_id = acct;
    DELETE FROM cue.own_cards WHERE owner_id = acct;
    INSERT INTO cue.own_cards (id, owner_id, position, label, display_name, role_title, organisation, phone1, phone2, email, website, city, colour, hidden, created_at, updated_at)
    SELECT CASE WHEN had ? pg_catalog.lower(e->>'id') THEN pg_catalog.lower(e->>'id')::uuid ELSE pg_catalog.gen_random_uuid() END,
           acct, ord::smallint, NULLIF(e->>'label', ''), e->>'displayName', NULLIF(e->>'roleTitle', ''), NULLIF(e->>'organisation', ''),
           NULLIF(e->>'phone1', ''), NULLIF(e->>'phone2', ''), NULLIF(e->>'email', ''), NULLIF(e->>'website', ''), NULLIF(e->>'city', ''), e->>'colour',
           ARRAY(SELECT pg_catalog.jsonb_array_elements_text(COALESCE(e->'hidden', '[]'::jsonb))),
           COALESCE((had->>pg_catalog.lower(e->>'id'))::timestamptz, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP
      FROM pg_catalog.jsonb_array_elements(p_cards) WITH ORDINALITY AS t(e, ord);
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
    since boolean;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    SELECT * INTO m FROM cue.merges WHERE owner_id = acct AND id = p_merge AND expires_at > CURRENT_TIMESTAMP FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    PERFORM 1 FROM cue.people WHERE owner_id = acct AND id = m.keep_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM cue.people WHERE id = m.gone_id) THEN RAISE EXCEPTION 'cue: that contact is already there'; END IF;
    r := m.record;
    g := jsonb_populate_record(NULL::cue.people, r->'gone'); b := jsonb_populate_record(NULL::cue.people, r->'keep'); a := jsonb_populate_record(NULL::cue.people, r->'after');

    -- "Do not contact" set on the kept contact since the merge was set on the person these two then were: it holds for
    -- both. One that was already set before the merge was the kept contact's own, and the other comes back as it was.
    since := a.state IS DISTINCT FROM 'blocked' AND EXISTS (SELECT 1 FROM cue.people p WHERE p.owner_id = acct AND p.id = m.keep_id AND p.state = 'blocked');
    INSERT INTO cue.people (id, owner_id, display_name, organisation, role_title, city, email, phone_e164, relationship, tie, met_at, notice_ref, state, website, work_address, source, version, created_at, updated_at)
    VALUES (m.gone_id, acct, g.display_name, g.organisation, g.role_title, g.city, g.email, g.phone_e164, g.relationship, g.tie, g.met_at, g.notice_ref, CASE WHEN since THEN 'blocked' ELSE g.state END, g.website, g.work_address, g.source, g.version + 1, g.created_at, CURRENT_TIMESTAMP);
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

-- Clears what has passed its time, for every account: merge records after their thirty days (a picture a merge set
-- aside goes with its record) and ledger rows after theirs. Until now each was cleared only when its own member next
-- merged or deleted something, so a member who stayed away kept them longer than the notice says.
CREATE FUNCTION cue.expire_old() RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    merges bigint; ledger bigint;
BEGIN
    DELETE FROM cue.merges WHERE expires_at < CURRENT_TIMESTAMP; GET DIAGNOSTICS merges = ROW_COUNT;
    DELETE FROM cue.erasures WHERE expires_at < CURRENT_TIMESTAMP; GET DIAGNOSTICS ledger = ROW_COUNT;
    RETURN jsonb_build_object('merges', merges, 'ledger', ledger);
END $$;
REVOKE ALL ON FUNCTION cue.expire_old() FROM PUBLIC;   -- the owner's only: the service login cannot call it

-- Once a day, where the server has a scheduler. A database without one (a test database) simply has the function.
-- If the scheduler cannot be switched on here, the rest of this migration still stands, and the notice says so.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
        BEGIN
            CREATE EXTENSION IF NOT EXISTS pg_cron;
            PERFORM cron.schedule('cue-expire-old', '17 2 * * *', 'select cue.expire_old()');
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'cue: the daily clearing was not scheduled: %', SQLERRM;
        END;
    END IF;
END $$;

COMMIT;
