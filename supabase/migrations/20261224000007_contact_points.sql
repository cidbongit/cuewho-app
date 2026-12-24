-- CueWho release 2D.1. A person can have several phone numbers and emails, each with a kind, a WhatsApp mark and one
-- main. The main number and email also stay on the person row, where everything already reads them. The account
-- carries the colour the member chose for their contact cards.
-- The service login can read contact points but not write them: every write goes through cue.set_contact_points,
-- which replaces one person's set as a whole, for the calling account only.
BEGIN;

ALTER TABLE cue.accounts ADD COLUMN card_colour text NOT NULL DEFAULT 'violet' CHECK (card_colour IN ('violet','indigo','ink','green','coral'));

CREATE TABLE cue.contact_points (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES cue.accounts(id) ON DELETE CASCADE,
    person_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('phone','email')),
    value text NOT NULL CHECK (length(value) <= 254),
    label text,
    whatsapp boolean NOT NULL DEFAULT false,
    is_main boolean NOT NULL DEFAULT false,
    position smallint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    FOREIGN KEY (owner_id,person_id) REFERENCES cue.people(owner_id,id) ON DELETE CASCADE,
    CONSTRAINT contact_points_shape CHECK (
        (kind = 'phone' AND value ~ '^\+[1-9][0-9]{6,14}$' AND label IS NOT NULL AND label IN ('mobile','office','home','other')) OR
        (kind = 'email' AND value ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' AND value = lower(value) AND label IS NULL AND NOT whatsapp))
);
CREATE UNIQUE INDEX contact_points_one_main ON cue.contact_points (owner_id,person_id,kind) WHERE is_main;
CREATE UNIQUE INDEX contact_points_once ON cue.contact_points (owner_id,person_id,kind,value);
ALTER TABLE cue.contact_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE cue.contact_points FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_contact_points ON cue.contact_points USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
REVOKE ALL ON cue.contact_points FROM PUBLIC;
GRANT SELECT ON cue.contact_points TO cue_service;

-- Replaces one person's numbers and emails. p_points is a list of {kind, value, label, whatsapp, main}, in the order
-- to keep. At most six numbers and four emails; where there are any of a kind, exactly one is the main one.
CREATE FUNCTION cue.set_contact_points(p_person uuid, p_points jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    acct uuid := NULLIF(pg_catalog.current_setting('cue.account_id', true), '')::uuid;
    phones integer; emails integer; main_phones integer; main_emails integer;
BEGIN
    IF acct IS NULL THEN RAISE EXCEPTION 'cue: no account'; END IF;
    PERFORM 1 FROM cue.people WHERE owner_id = acct AND id = p_person;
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
REVOKE ALL ON FUNCTION cue.set_contact_points(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cue.set_contact_points(uuid, jsonb) TO cue_service;

-- People already saved: their number and email become their main ones. A value that is not a full number or address
-- is left on the person as it is and gets no row here.
INSERT INTO cue.contact_points (id, owner_id, person_id, kind, value, label, is_main, position)
SELECT gen_random_uuid(), owner_id, id, 'phone', phone_e164, 'mobile', true, 1 FROM cue.people WHERE phone_e164 ~ '^\+[1-9][0-9]{6,14}$';
INSERT INTO cue.contact_points (id, owner_id, person_id, kind, value, is_main, position)
SELECT gen_random_uuid(), owner_id, id, 'email', lower(email), true, 2 FROM cue.people WHERE lower(email) ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$';
COMMIT;
