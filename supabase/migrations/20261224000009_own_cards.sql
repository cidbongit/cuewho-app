-- CueWho release 2E.2. The member's own cards: up to six, one for each business or role, which the member can show
-- as a QR code or share as a contact file. They are the member's own details, seen by no one else.
-- The service login can read them but not write them: every write goes through cue.set_own_cards, which replaces
-- the calling account's set as a whole. The first card in the list is the main one.
BEGIN;

CREATE TABLE cue.own_cards (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES cue.accounts(id) ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 6),
    label text CHECK (length(label) BETWEEN 1 AND 40),
    display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
    role_title text CHECK (length(role_title) BETWEEN 1 AND 160),
    organisation text CHECK (length(organisation) BETWEEN 1 AND 160),
    phone1 text CHECK (phone1 ~ '^\+[1-9][0-9]{6,14}$'),
    phone2 text CHECK (phone2 ~ '^\+[1-9][0-9]{6,14}$'),
    email text CHECK (length(email) <= 254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' AND email = lower(email)),
    website text CHECK (length(website) BETWEEN 1 AND 240 AND website !~ '[[:space:]]'),
    city text CHECK (length(city) BETWEEN 1 AND 80),
    colour text NOT NULL CHECK (colour IN ('violet','indigo','ink','green','coral')),
    -- The lines the member has switched off: they stay with the card but go on no code and in no contact file.
    hidden text[] NOT NULL DEFAULT '{}' CHECK (hidden <@ ARRAY['role','organisation','phone1','phone2','email','website','city']),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    UNIQUE (owner_id,position)
);
ALTER TABLE cue.own_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE cue.own_cards FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_own_cards ON cue.own_cards USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
REVOKE ALL ON cue.own_cards FROM PUBLIC;
GRANT SELECT ON cue.own_cards TO cue_service;

-- Replaces the calling account's cards. p_cards is a list, in the order to keep, of
-- {id?, label, displayName, roleTitle, organisation, phone1, phone2, email, website, city, colour, hidden}.
-- A card keeps its id (and the day it was first made) when the id given is already one of this account's cards;
-- any other id is ignored and a new one made, so nobody's card can be taken over by naming its id.
CREATE FUNCTION cue.set_own_cards(p_cards jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    had jsonb;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    PERFORM 1 FROM cue.accounts WHERE id = acct;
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
REVOKE ALL ON FUNCTION cue.set_own_cards(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cue.set_own_cards(jsonb) TO cue_service;
COMMIT;
