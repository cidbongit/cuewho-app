-- Migration 13 as applied to the live database (25 December 2026). The same result as
-- supabase/migrations/20261225000013_tidy.sql, reached by changing the two functions where they stand; it refuses to
-- run unless each function is exactly as migrations 11 and 12 left it, and unless each result is byte for byte the
-- function in that file (checked by fingerprint before anything is replaced).
ALTER TABLE cue.erasures ADD COLUMN keep_id uuid;
ALTER TABLE cue.erasures ADD CONSTRAINT erasures_keep_check CHECK (keep_id IS NULL OR kind = 'merge');

DO $do$
DECLARE
  f record; src text; def text; pos int; eol int;
  old_ins constant text := $s$    INSERT INTO cue.erasures (id, kind, record_id, expires_at) VALUES (receipt, 'merge', p_gone, CURRENT_TIMESTAMP + interval '35 days');$s$;
  new_ins constant text := $s$    INSERT INTO cue.erasures (id, kind, record_id, keep_id, expires_at) VALUES (receipt, 'merge', p_gone, p_keep, CURRENT_TIMESTAMP + interval '35 days');$s$;
  anchor constant text := $s$    UPDATE cue.events SET person_id = m.gone_id WHERE owner_id = acct AND person_id = m.keep_id AND id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(r->'events') x);$s$;
  added constant text := $s$
    -- A follow-up that has just gone back takes the rest of its history with it: a line written while the two were
    -- one contact (the follow-up closed, say) is not in the merge's record, and used to stay behind on the kept contact.
    UPDATE cue.events e SET person_id = m.gone_id FROM cue.tasks t
     WHERE e.owner_id = acct AND e.person_id = m.keep_id AND e.task_id = t.id
       AND t.owner_id = acct AND t.person_id = m.gone_id
       AND t.id IN (SELECT x::uuid FROM pg_catalog.jsonb_array_elements_text(r->'tasks') x);$s$;
BEGIN
  SELECT p.oid, p.prosrc INTO STRICT f FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'cue' AND p.proname = 'merge_people';
  IF md5(f.prosrc) <> 'c9076227199d806d879a5cb3c37eeb24' THEN RAISE EXCEPTION 'merge_people is not as migration 11 left it'; END IF;
  IF (length(f.prosrc) - length(replace(f.prosrc, old_ins, ''))) <> length(old_ins) THEN RAISE EXCEPTION 'merge_people: the ledger line is not there exactly once'; END IF;
  src := replace(f.prosrc, old_ins, new_ins);
  IF md5(src) <> '491fc09dcaedf03434b88cabe8e32712' THEN RAISE EXCEPTION 'merge_people: the result is not the function in migration 13'; END IF;
  def := pg_catalog.pg_get_functiondef(f.oid);
  IF (length(def) - length(replace(def, f.prosrc, ''))) <> length(f.prosrc) THEN RAISE EXCEPTION 'merge_people: its text is not in its definition exactly once'; END IF;
  EXECUTE replace(def, f.prosrc, src);

  SELECT p.oid, p.prosrc INTO STRICT f FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'cue' AND p.proname = 'undo_merge';
  IF md5(f.prosrc) <> '5e2161168bb0c7c6c372c8a5d4145196' THEN RAISE EXCEPTION 'undo_merge is not as migration 12 left it'; END IF;
  IF (length(f.prosrc) - length(replace(f.prosrc, anchor, ''))) <> length(anchor) THEN RAISE EXCEPTION 'undo_merge: the history line is not there exactly once'; END IF;
  src := replace(f.prosrc, anchor, anchor || added);
  IF md5(src) <> '1445b29c395c25b9bb5b98501fb1d08d' THEN RAISE EXCEPTION 'undo_merge: the result is not the function in migration 13'; END IF;
  def := pg_catalog.pg_get_functiondef(f.oid);
  IF (length(def) - length(replace(def, f.prosrc, ''))) <> length(f.prosrc) THEN RAISE EXCEPTION 'undo_merge: its text is not in its definition exactly once'; END IF;
  EXECUTE replace(def, f.prosrc, src);
END
$do$;
