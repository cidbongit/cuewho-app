-- CueWho release 1A. The restricted runtime login and the receipt result column.
-- The login is given no password here. One is set out of band at deployment and never stored in this repository.
-- Least privilege: only the tables release 1A uses, and no DELETE on anything.
BEGIN;
CREATE ROLE cue_service LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
ALTER ROLE cue_service SET search_path = cue, pg_catalog;
GRANT USAGE ON SCHEMA cue TO cue_service;
GRANT SELECT, INSERT, UPDATE ON cue.accounts TO cue_service;
GRANT SELECT, INSERT, UPDATE ON cue.people, cue.facts, cue.links, cue.tasks, cue.events TO cue_service;
GRANT SELECT, INSERT ON cue.operations TO cue_service;
-- A receipt may keep the ids, versions and state fields of its response. Never free text.
ALTER TABLE cue.operations ADD COLUMN result jsonb CHECK (result IS NULL OR pg_column_size(result) <= 2048);
COMMIT;
