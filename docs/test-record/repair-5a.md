# Test record: repair 5, first batch (the database's own guards)

25 December 2026. Database only: migration 12. No service change, no site change, no new notice. The first of three
batches of the minor findings of the independent review of Stage 2.

## What was wrong, and what is now so

Each of these was a rule the service kept and the database did not, or a clearing that depended on the member
coming back.

| Finding | Now |
|---|---|
| A contact's other card could hold two numbers, or two emails, in one entry, or an empty entry, if written past the service | Two new checks on the table: each entry holds one, and none is empty |
| The list of switched-off lines on a member's own card had no limit | At most seven, the number of lines there are |
| With photos switched off for an account, only the service refused a photo | The database refuses it too |
| The service login could file a photo straight under a merge, where only a merge should set a picture aside | The database refuses it. Merge and undo still set a picture aside and return it |
| The three replace-all functions (a contact's numbers, a contact's other cards, a member's own cards) did not hold their contact or account while working | Each now holds it until it is done |
| Merge records, the pictures they set aside, and ledger rows were cleared only when their own member next merged or deleted something | One function clears all that is past its time, for every account. Where the server has a scheduler it runs once a day, at 02:17 UTC |
| "Do not contact" set after a merge came back as active on the other contact when the merge was undone | It holds for both. One already set before the merge stays the kept contact's own |

## What changed

- **Migration 12, `database_guards`.** Three check constraints; the photos row rule replaced by a stricter one; four
  functions replaced (`set_contact_points`, `set_person_cards`, `set_own_cards`, `undo_merge`), each generated from
  its last definition with one asserted change; one new function, `cue.expire_old()`, which only the owner can
  call; and a daily job for it, made only where the `pg_cron` extension is available.
- **`test/db/access.test.ts`.** The rule "every row rule keys on the signed-in account and nothing else" now names
  the one table that asks more of a row being written, and pins its exact wording.
- **`docs/ops/restore.md`.** The schema values after migration 12, and a line on the daily job after a restore.

## A change to the live server beyond the `cue` schema

`pg_cron` is available on the live project and not installed. This migration installs it and schedules one job,
`cue-expire-old`. It is a Supabase-provided extension at no extra cost. If it cannot be switched on, the rest of
the migration still applies and a notice says so. It cannot be tested here: the test databases have no scheduler.

## Checks

| Check | Result |
|---|---|
| Type check | clean |
| Unit, service and database tests | 605 passed, 62 files (was 599 in 61). Six new, in `test/db/repair5.test.ts` |
| Browser tests | 179 passed |
| Smoke run, real entry under Deno on PostgreSQL | 93 of 93 |
| Restore drill | Passed, 13 of 13 (a picture set aside by a merge was added to its story) |
| Local schema fingerprint after migration 12 | `cons f9b55bfe…`, `cons_flat 67d91d1d…`, `pol e3f12db6…`, `fn af88cfe2…`; columns, indexes, triggers, row-rule switches and table grants unchanged; 25 tables, 24 policies |
| Read on live before applying (nothing written) | No stored card would fail the new checks (0 other cards, 3 own cards); both accounts have photos on; no merge record or ledger row is past its time |

## Honest notes

1. The holding of a contact or account by the replace-all functions is checked by reading each function's
   definition, not by racing two calls. Through the service the row was already held by the save that calls them.
2. The daily job is not tested anywhere. After the migration it is checked by reading the job list on live; that
   it runs is known only after 02:17 UTC.
3. No second reviewer read this branch.

## Deployment

Approved by Felix at 02:29 on 25 December 2026 ("go"). One step: migration 12 to the live database. No service
deploy and no site upload.

- **First attempt.** The connector asked Felix to confirm and had no answer in two minutes. Checked: nothing was
  applied. Felix said "go" again at 02:33.
- **Database.** Migration 12 (`database_guards`) applied to the live project at about 02:35 Lagos. The schema
  fingerprint on live then matched the local one item for item: `cons f9b55bfe…`, `cons_flat 67d91d1d…`,
  `pol e3f12db6…`, `fn af88cfe2…`; columns, indexes, triggers, row-rule switches and table grants unchanged; 25
  tables, 24 policies, 12 migrations.
- **The scheduler.** `pg_cron` 1.6.4 is installed. One job is listed and active: `cue-expire-old`, `17 2 * * *`,
  `select cue.expire_old()`, run as `postgres`. The service login cannot call the function.
- **The job runs.** Checked at 03:50 on 25 December: `cron.job_run_details` shows its first run at 03:17:00 Lagos,
  succeeded, in 3 milliseconds.
