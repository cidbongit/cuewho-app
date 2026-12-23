# Restoring the CueWho database from a backup

Status: written for release 1C on 23 December 2026. **These steps have not been run.** The restore exercise in the
engineering pack (X12: restore within 4 hours, lose at most 15 minutes of changes) is not part of Stage 1 and
needs its own go-ahead, because it restores the live project.

## What exists

- The `cuewho` Supabase project (ref `qfzptzointccxkdfodcs`, London) is on the Pro plan, which keeps one backup a
  day for seven days. Point-in-time recovery is a paid add-on and is not switched on.
- So a restore can lose up to a day of changes, and a deleted record can still exist in a backup for up to seven
  days. The screens and the privacy notice say "up to seven days" for that reason.
- `cue.erasures` is the deletion ledger: one row per deletion with the receipt id, the kind of record, the
  record's id and the time. Rows are kept for 35 days, longer than any backup. It holds no names and no text.

## Why the ledger matters

A backup taken before a deletion still contains the deleted record. Restoring it would bring the record back.
Before the service is reopened after a restore, every deletion made since the backup was taken has to be applied
again.

## Steps

1. Close the service first. In the Supabase dashboard, set the edge function `api` secret `CUE_DB_URL` to an
   invalid value, or remove the Vault entry `cue_service_login`; the function then answers 500 to everything
   (this behaviour is tested in `test/entry/smoke.mjs`). Members see "Something went wrong" and nothing is read
   or written.
2. Before restoring, copy the ledger out of the current database, because the restore will replace it with the
   older one:

   ```sql
   select id, kind, record_id, erased_at, expires_at from cue.erasures order by erased_at;
   ```

   Save the result somewhere outside the database. It holds ids and times only.
3. In the Supabase dashboard: Database, Backups, choose the backup, Restore. The project is unavailable while it
   runs.
4. Apply the saved deletions again, oldest first, as the database owner. For each saved row with
   `erased_at` later than the backup's time:

   - `kind = 'account'`: `delete from cue.accounts where id = '<record_id>'; delete from auth.users where id = '<record_id>';`
   - any other kind: delete the row with that id from its table (`people`, `facts`, `links`, `tasks`, `projects`,
     `requests`). Deleting a person removes their notes, follow-ups, history and routes with them.

   Then put the saved ledger rows back into `cue.erasures`, so the record of each deletion survives the restore.
5. Check before reopening:
   - `select count(*) from cue.erasures e join cue.people p on p.id = e.record_id;` (and the same for the other
     tables) returns 0: nothing in the ledger still exists.
   - `docs/ops/schema-fingerprint.sql` gives the same digests as a database built from the migration files.
   - Sessions: sign-ins ended before the backup time are valid again in a restored `auth` schema. Sign everyone
     out (Authentication, Users, sign out all) so each member signs in afresh.
6. Reopen: restore the function's secret or the Vault entry, then run the live checks in the test record (health,
   401 without a token, a founder reads their own people).
7. Tell the members what happened, what time the data was restored to, and that anything they saved after that
   time needs entering again.

## Not covered

- A restore to a second project to rehearse this without touching the live one. That is the sensible way to run
  X12 and should be done before anyone beyond the founders is invited.
- Step 4 by script. It is written out by hand above; with two members that is workable. It should become a
  reviewed script before the pilot.
