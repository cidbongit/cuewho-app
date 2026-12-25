# Restoring the CueWho database from a backup

Status: rewritten on 25 December 2026 (repair 4, after the independent review of Stage 2). Steps 2, 4 and 5 have
been rehearsed, on a database built here from the migration files, with a real backup file made by `pg_dump` and
restored by `pg_restore` (`npm run restore-drill`; the result is at the end). **Steps 1, 3, 6 and 7 have not been
run:** they happen in the Supabase dashboard on the live project, and a rehearsal of those needs its own go-ahead.

The earlier version of this page (release 1C) is withdrawn. Followed as written, it would have deleted contacts the
member never deleted: see "What was wrong with the earlier procedure".

## What exists

- The `cuewho` Supabase project (ref `qfzptzointccxkdfodcs`, London) is on the Pro plan, which keeps one backup a
  day for seven days. Point-in-time recovery is a paid add-on and is not switched on.
- So a restore can lose up to a day of changes, and a deleted record can still exist in a backup for up to seven
  days. The screens and the privacy notice say "up to seven days" for that reason.
- `cue.erasures` is the ledger. Rows are kept for 35 days, longer than any backup. It holds a receipt id, a kind,
  a record id and a time: no names and no text. Since release 2D.2 it holds two kinds of row that are **not**
  deletions:

  | Kind | What it records | Is it a deletion? |
  |---|---|---|
  | `account` | A member deleted their account | Yes |
  | `person`, `fact`, `link`, `task`, `project`, `request` | A member deleted that record | Yes |
  | `meeting` (since 2A) | A member deleted a "met" history line | Yes |
  | `photo` (since 2B) | A member removed a photo | Yes |
  | `merge` (since 2D.2) | Two contacts were merged; the record id is the one merged away. Since migration 13 the row also names the contact it went into | **No** |
  | `unmerge` (since 2D.2) | A merge was undone; the record id is the contact that came back | **No** |

- A photo is kept inside the database, so a backup holds photos too, and a restore brings back a removed one
  until the replay below removes it again.

## Why the ledger matters

A backup taken before a deletion still contains the deleted record. Restoring it brings the record back. Before the
service is reopened after a restore, every deletion made since the backup has to be applied again.

Merges need care. A merge made since the backup is simply lost by the restore: the two contacts are back as two,
which loses nothing. Two cases need action, and the replay script handles both:

1. **A merge the backup holds was undone afterwards, and then one of the two was deleted.** In the backup the two
   are still one contact, so the deletion would find nothing. The undo is applied again first.
2. **A contact was merged into another since the backup, and that other was then deleted.** The member no longer
   has either. The restore brings the first one back on its own, so it is removed. The replay follows each such
   merge to the contact it went into: if that one was deleted afterwards, the first goes; if it was merged onward,
   the next one is asked the same; if the member still has it, the first is left as a contact of its own. A `merge`
   row written before migration 13 does not say where the merge went, and is removed as before.

## Who does what

- **Felix**, in the Supabase dashboard: steps 1, 3 and 6 (closing the service, choosing the backup, reopening).
- **Claude**, through the Supabase connector, each statement approved by Felix: steps 2, 4 and 5. The three files
  are in this folder and are run exactly as they are.

## Steps

1. **Close the service.** In the Supabase dashboard, set the edge function `api` secret `CUE_DB_URL` to an invalid
   value, or remove the Vault entry `cue_service_login`. The function then answers 500 to everything (tested in
   `test/entry/smoke.mjs`). Members see "Something went wrong" and nothing is read or written. Do this first, so
   nothing is deleted between step 2 and step 3.
2. **Copy the ledger out.** Run `restore-save.sql` on the live database, as the database owner. It returns one
   piece of text. Keep that text outside the database (a file on Felix's computer, and in the chat). It holds ids
   and times only: the ledger, and which contacts are at that moment merged into another.
3. **Restore.** In the Supabase dashboard: Database, Backups, choose the backup, Restore. The project is
   unavailable while it runs. Note which backup was chosen and its time.
4. **Apply the deletions again**, on the restored database, as the database owner:
   - a. Run the text saved in step 2. It makes a schema of its own, `cue_restore`, beside the restored data, and
     ends by saying how many rows it holds.
   - b. Run `restore-replay.sql`. It is one statement: if any part fails nothing is changed, and it can be run
     again. It works out for itself which ledger rows are newer than the backup (those the restored ledger does
     not hold), so no time is typed in. It applies them oldest first, handles the two merge cases above, and puts
     every saved ledger row back.
   - c. Read what it did: `select kind, did, count(*) from cue_restore.report group by 1, 2;`
5. **Check before reopening.**
   - Run `restore-check.sql`. It must return no rows. Each row it returns is something the ledger says was
     deleted that still exists.
   - Run `schema-fingerprint.sql` and compare with a database built from the migration files. Every value must be
     equal, with one allowance: after a restore from a logical backup, `cons` can differ (three constraints are
     worded with fewer brackets, with the same meaning). `cons_flat` must be equal. The values after migration 12:
     `cols 8f52e07d…`, `cons f9b55bfe…`, `cons_flat 67d91d1d…`, `idx 94050dff…`, `pol e3f12db6…`,
     `trg 47a49350…`, `fn af88cfe2…`, `rls ecbb7971…`, 25 tables, 24 policies.
   - The daily clearing (migration 12) is a scheduled job outside the `cue` schema. A restore may or may not bring
     it back: check `select jobname, schedule, command from cron.job;` shows `cue-expire-old`, and if it does not,
     schedule it again: `select cron.schedule('cue-expire-old', '17 2 * * *', 'select cue.expire_old()');`
   - Sessions: sign-ins ended before the backup time are valid again in a restored `auth` schema. Sign everyone
     out (Authentication, Users, sign out all) so each member signs in afresh.
   - Remove the working schema when the checks have passed: `drop schema cue_restore cascade;`
6. **Reopen.** Put back the function's secret or the Vault entry, then run the live checks in the latest test
   record: health, 401 without a token, a founder reads their own people.
7. **Tell the members** what happened, the time the data was restored to, and that anything saved after that time
   needs entering again. A merge made after that time needs making again; a merge undone after that time has been
   undone again for them.

## What was wrong with the earlier procedure

- It said to delete "the row with that id from its table" for every ledger row newer than the backup. For a
  `merge` row that id is a contact the member merged, not one they deleted: the contact would have been deleted,
  with the notes the member still had.
- Its check, "nothing in the ledger still exists", fails on a correct database as soon as one merge has been
  undone, because the contact that came back is in the ledger. On 25 December 2026 the live ledger already held
  one `merge` row and one `unmerge` row.
- It did not know `meeting` and `photo` rows.
- It asked for the backup's time to be typed in. The replay now needs none.

A test (`test/db/restore.test.ts`) now fails if a new kind of ledger row is added to the database without the
replay being taught it.

## The drill of 25 December 2026

`npm run restore-drill`, on PostgreSQL built here from the eleven migration files. Two invented members. Before
the backup: fifteen contacts, a merge, two meetings, a photo, one deletion. After it: three contacts deleted, a
note deleted, three merges, two undos, a meeting and a photo removed, a contact added, and one member's account
deleted.

| Step | Time (one run) | Result |
|---|---|---|
| Backup taken (`pg_dump`, custom format) | 72 ms | 167 KB |
| Step 2: ledger and live merges copied out | 1 ms | 20 lines, ids and times only |
| Step 3: backup restored (`pg_restore`) | 251 ms | On the backup alone, 7 of the 12 lines below were wrong: deleted things were back |
| Step 4a: saved text run | 4 ms | |
| Step 4b: replay | 23 ms | 3 contacts, 1 note, 1 meeting, 1 photo and 1 account deleted again; 1 undo applied again; 1 contact removed that had been merged into a deleted one; 3 merges left alone |
| Step 5: check | 1 ms | No rows |
| Step 5: schema | 50 ms | Equal, with `cons` worded differently and `cons_flat` equal |
| Replay run a second time | 3 ms | Nothing changed |

After the restore and the replay, all twelve were as they should be: an untouched contact and its note there; a
contact deleted before the backup not there; a contact deleted after it, and its note, not there; a deleted note
gone and its contact kept; a contact merged into a deleted one gone; a contact that was only merged still there
with its note; a contact unmerged and then deleted gone, and the one it had been merged into kept; two contacts
merged and unmerged both there; a deleted meeting gone and the other kept; a deleted photo gone; the deleted
account, its contacts and its sign-in gone; the other account there.

The drill found one thing the earlier page had wrong: its schema check would have failed after a real restore,
for the bracket wording above. Supabase's own pages say small databases are backed up logically; which kind this
project's backups are was not confirmed.

## Not covered

- **The restore in the dashboard itself, and closing and reopening the service.** The honest way to rehearse them
  is Supabase's "restore to a new project", which makes a second, separately billed project from a backup and
  leaves the live one alone. That needs a go-ahead with the cost shown, and should be done before anyone beyond
  the founders is invited. It would also settle the 4-hour target in the engineering pack (X12), which this drill
  cannot: the database steps here took under a second on a few dozen rows.
- **A `merge` row written before migration 13** (25 December 2026) does not name the contact the merge went into.
  For such a row the replay keeps the earlier rule, which removes a contact that was merged into a second that was
  itself merged into a third, even though the member still has it. Such rows leave the ledger 35 days after they
  were written. Text saved by the step 2 file as it was before migration 13 is read the same way.
- **Sign-in records.** A member who signed up after the backup has no sign-in after the restore and has to be
  invited again. An account deleted after the backup has its sign-in removed again by the replay.
- **Two members acting at the same moment as step 2.** Step 1 closes the service first for that reason.
