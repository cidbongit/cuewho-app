-- Restore, step 2. Run on the live database BEFORE restoring a backup, as the database owner.
-- It returns one piece of text. Keep that text outside the database: the restore replaces everything, this included.
-- The text holds ids and times only: the deletion ledger, and which contacts are at this moment merged into another.
-- A 'merge' row also names the contact the merge went into (keep_id, since migration 13); %L writes NULL where there is none.
-- Run after the restore (step 4a), it puts those rows in a schema of their own, cue_restore, beside the restored data.
select 'create schema if not exists cue_restore;' || E'\n'
    || 'drop table if exists cue_restore.erasures, cue_restore.merges;' || E'\n'
    || 'create table cue_restore.erasures(id uuid primary key, kind text not null, record_id uuid not null, erased_at timestamptz not null, expires_at timestamptz not null, keep_id uuid);' || E'\n'
    || 'create table cue_restore.merges(gone_id uuid primary key);' || E'\n'
    || coalesce((select string_agg(format('insert into cue_restore.erasures values (%L, %L, %L, %L, %L, %L);', id, kind, record_id, erased_at, expires_at, keep_id), E'\n' order by erased_at, id) || E'\n' from cue.erasures), '')
    || coalesce((select string_agg(format('insert into cue_restore.merges values (%L);', gone_id), E'\n' order by gone_id) || E'\n' from cue.merges), '')
    || 'select (select count(*) from cue_restore.erasures) as ledger_rows, (select count(*) from cue_restore.merges) as merged_now;' as saved
