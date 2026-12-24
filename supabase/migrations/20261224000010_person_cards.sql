-- CueWho release 2E.3. A contact with more than one card. The main card stays where it has always been, on the person
-- row (role, organisation, website, work address). Up to five more are kept here, one for each other business or
-- role, each with the numbers and emails printed on it.
-- The service login can read them but not write them. cue.set_person_cards replaces one contact's other cards as a
-- whole; cue.move_person_cards and cue.return_person_cards carry them across a merge and back when it is undone.
BEGIN;

CREATE TABLE cue.person_cards (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES cue.accounts(id) ON DELETE CASCADE,
    person_id uuid NOT NULL,
    position smallint NOT NULL DEFAULT 0,
    role_title text CHECK (length(role_title) BETWEEN 1 AND 240),
    organisation text CHECK (length(organisation) BETWEEN 1 AND 240),
    website text CHECK (length(website) BETWEEN 1 AND 240 AND website !~ '[[:space:]]'),
    work_address text CHECK (length(work_address) BETWEEN 1 AND 240),
    city text CHECK (length(city) BETWEEN 1 AND 240),
    phones text[] NOT NULL DEFAULT '{}' CHECK (cardinality(phones) <= 6 AND array_to_string(phones, ' ') ~ '^(\+[1-9][0-9]{6,14}( |$))*$'),
    emails text[] NOT NULL DEFAULT '{}' CHECK (cardinality(emails) <= 4 AND array_to_string(emails, ' ') ~ '^([^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+( |$))*$' AND array_to_string(emails, ' ') = lower(array_to_string(emails, ' '))),
    -- Set while a card sits on the contact it was merged into: the contact it came from, so an undo can send it back.
    came_from uuid,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    FOREIGN KEY (owner_id,person_id) REFERENCES cue.people(owner_id,id) ON DELETE CASCADE,
    CONSTRAINT person_cards_not_empty CHECK (COALESCE(role_title, organisation, website, work_address, city) IS NOT NULL OR cardinality(phones) + cardinality(emails) > 0)
);
CREATE INDEX person_cards_ix_person ON cue.person_cards (owner_id,person_id,position);
ALTER TABLE cue.person_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE cue.person_cards FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_person_cards ON cue.person_cards USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
REVOKE ALL ON cue.person_cards FROM PUBLIC;
GRANT SELECT ON cue.person_cards TO cue_service;

-- Replaces one contact's other cards. p_cards is a list, in the order to keep, of
-- {id?, roleTitle, organisation, website, workAddress, city, phones, emails}. At most five.
-- A card keeps its id, the day it was made and where it came from when the id given is already one of this contact's.
CREATE FUNCTION cue.set_person_cards(p_person uuid, p_cards jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    had jsonb;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    PERFORM 1 FROM cue.people WHERE owner_id = acct AND id = p_person;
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

-- For a merge: every other card of p_from moves to p_to, after the cards p_to already has, marked with where it
-- came from. Refused when the two together would have more than five. Returns how many moved.
CREATE FUNCTION cue.move_person_cards(p_from uuid, p_to uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    moved integer;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    IF p_from = p_to OR (SELECT pg_catalog.count(*) FROM cue.people WHERE owner_id = acct AND id IN (p_from, p_to)) <> 2 THEN RAISE EXCEPTION 'cue: no such person'; END IF;
    IF (SELECT pg_catalog.count(*) FROM cue.person_cards WHERE owner_id = acct AND person_id IN (p_from, p_to)) > 5 THEN RAISE EXCEPTION 'cue: too many cards'; END IF;
    UPDATE cue.person_cards SET person_id = p_to, came_from = p_from, position = position + 100 WHERE owner_id = acct AND person_id = p_from;
    GET DIAGNOSTICS moved = ROW_COUNT;
    RETURN moved;
END $$;

-- For undoing a merge: the cards that came from p_gone and are still on p_keep go back to p_gone.
CREATE FUNCTION cue.return_person_cards(p_keep uuid, p_gone uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    moved integer;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    IF p_keep = p_gone OR (SELECT pg_catalog.count(*) FROM cue.people WHERE owner_id = acct AND id IN (p_keep, p_gone)) <> 2 THEN RAISE EXCEPTION 'cue: no such person'; END IF;
    UPDATE cue.person_cards SET person_id = p_gone, came_from = NULL, position = GREATEST(position - 100, 0) WHERE owner_id = acct AND person_id = p_keep AND came_from = p_gone;
    GET DIAGNOSTICS moved = ROW_COUNT;
    RETURN moved;
END $$;
REVOKE ALL ON FUNCTION cue.set_person_cards(uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION cue.move_person_cards(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION cue.return_person_cards(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cue.set_person_cards(uuid, jsonb) TO cue_service;
GRANT EXECUTE ON FUNCTION cue.move_person_cards(uuid, uuid) TO cue_service;
GRANT EXECUTE ON FUNCTION cue.return_person_cards(uuid, uuid) TO cue_service;
COMMIT;
