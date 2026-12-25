# Test record: repair 4 (the restore procedure, and a first drill)

25 December 2026. Documents, three SQL files, a test and a drill tool. **Nothing in the live app changed:** no
migration, no service deploy, no site upload. The fourth repair after the independent review of Stage 2; it covers
review item 15.

## What was wrong

`docs/ops/restore.md` was written for release 1C and never run. Since release 2D.2 the ledger also records merges
and undos, which are not deletions. Followed as written after a restore, the page would have deleted a contact the
member had only merged, and its own check would have failed on a correct database. It also did not know the
`meeting` and `photo` rows added in 2A and 2B. On the day of this repair the live ledger already held one `merge`
row and one `unmerge` row, so this was not hypothetical.

## What was made

- **`docs/ops/restore.md`**, rewritten: what each kind of ledger row means, who does which step, the steps, what
  was wrong before, the drill's result, and what is still not covered.
- **`docs/ops/restore-save.sql`** (step 2): copies the ledger and the live merges out as one piece of text, ids
  and times only.
- **`docs/ops/restore-replay.sql`** (step 4): one statement that applies every deletion made since the backup,
  re-applies an undo where the backup still holds the two contacts as one, removes a contact that was merged into
  one since deleted, and puts the ledger back. All or nothing; safe to run twice; needs no time typed in; refuses
  a kind of row it does not know; refuses to run as a login the row rules would hold back.
- **`docs/ops/restore-check.sql`** (step 5): must return no rows.
- **`docs/ops/schema-fingerprint.sql`**: one value added, `cons_flat` (see "What the drill found").
- **`test/db/restore.test.ts`** with **`test/db/restore-scenario.ts`**: the rehearsal as an automated test, part of
  `npm test`.
- **`tools/restore-drill.ts`** (`npm run restore-drill`): the same story on a real PostgreSQL, with a backup file
  made by `pg_dump` and restored by `pg_restore`.

## Checks

| Check | Result |
|---|---|
| Type check | clean |
| Unit, service and database tests | 599 passed, 61 files (was 595 in 60). Four new, in `test/db/restore.test.ts` |
| Rehearsal test | On the restored backup alone, deleted things are back. After the replay all twelve lines of the story are as they should be, the check returns no rows, every earlier ledger row is present, and a second replay changes nothing |
| The rehearsal can fail | With the two merge rules taken out of the replay on purpose, the test failed; put back, it passed |
| A new kind of ledger row | A test reads the kinds the database allows and fails unless the replay names each one |
| Drill on real PostgreSQL | Passed: 12 of 12. Backup 167 KB; restore about a quarter of a second; replay about 20 ms; under one second in all |
| Read on live (nothing written) | The connector's login is `postgres`, which the row rules do not hold back, so the replay could run there. `cons` and `cons_flat` on live equal the local values. The live ledger holds 2 `person`, 1 `photo`, 1 `merge` and 1 `unmerge` rows; no contacts are merged at present |

## What the drill found

After a backup was written out and read back in, three CHECK constraints came back worded with fewer brackets
(the same rule, written flat). The schema check in the procedure compares wording, so it would have reported a
difference after a real restore and stopped the reopening for no reason. The fingerprint now also gives
`cons_flat`, the same digest with brackets left out, and the procedure says which one must be equal.

## Honest notes

1. **The dashboard steps were not rehearsed.** Closing the service, choosing a backup in Supabase, restoring the
   live project, reopening: none of that was run. The drill stands a local `pg_dump` file in for the backup.
2. **Which kind of backup the project has was not confirmed.** Supabase's own pages say small databases are backed
   up logically, which is the kind the drill used.
3. **The 4-hour target (X12) is not shown by this drill.** It ran in under a second on a few dozen rows.
4. The three SQL files were written after the test, and the test passed the first time they existed. That is why
   the replay was then broken on purpose to see the test fail.
5. No second reviewer read this branch.

## Still open, known

1. A contact merged into a second that was itself merged into a third, all since the backup, is removed by the
   replay; the third is unaffected. Closing this needs the ledger to record the kept contact's id on a `merge`
   row: a database change, for Felix to decide.
2. A rehearsal of the real restore, by Supabase's "restore to a new project" (a second, separately billed
   project). Needs a go-ahead with the cost shown; due before anyone beyond the founders is invited.
3. Photos still have no deletion date (as recorded in the 2B upload safety report).

Item 1 above was closed on 25 December 2026 by migration 13 (see `2C-patch-3.md`): a `merge` row names the contact it went
into, and the replay follows it.

## Deployment

None. This repair changes no part of the running app. Felix approved the merge into `main` at 02:00 on 25 December
2026 ("go").
