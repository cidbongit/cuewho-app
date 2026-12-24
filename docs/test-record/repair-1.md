# Test record: repair 1 (merge, undo and delete)

24 December 2026. Database and service only; no change to the site or the notice. The first repair after the
independent review of Stage 2 (same day). It covers review items 1, 2, 3, 5 and 6. Tests were written first and seen
to fail on the code as it stood, except where said under "Honest notes".

## What was wrong, and what is now so

| Review item | Fault | Now |
| --- | --- | --- |
| 1 (serious) | A member unticks the kept contact's own number or email on the merge screen, then undoes the merge. The kept contact was left without them. | Undo gives back every number and email the kept contact had before the merge and the merge dropped, with its main one. What the member added since stays. Never more than six numbers or four emails; what is there now comes first, then the one that was main. |
| 2 | Three records of one person merged in two steps, undone oldest first: a number two of them shared was lost; a route ended at the wrong contact; a contact photo stayed hidden. | A number another still-merged contact also had is left in place. Each end of a route is put back on its own, whichever merge is undone first, including a route waiting in a later merge's record. A photo a later merge set aside takes the emptied place, and still goes home when its own merge is undone. After both undos the kept contact has only what was its own. |
| 3 | A merge that took out a duplicate route took with it a shortlist place that used the route, and the message drafted there. Undo did not bring them back. | The place moves to the kept contact's matching route and keeps its draft; undo points it back. A place that used the route between the two contacts themselves stays with no route, and undo restores it. |
| 5 | A route note about a third person stayed inside a merge record after that person was deleted. | Deleting a person removes any route to or from them held in a merge record. The undo still works. |
| 6 | The database's merge deleted the other contact's other cards unless the service had moved them first. | The merge moves them itself and refuses more than six cards together; the undo sends them back itself. The service no longer calls the two helper functions; they stay in the database and find nothing to do. |

## What changed

- **Migration 11, `merge_repairs`.** No table, policy, grant or trigger changes. Three functions replaced:
  `cue.merge_people`, `cue.undo_merge`, `cue.erase_record`. The file is generated from the functions as they stood
  in migrations 8 and 6, with each change applied at one asserted place, so nothing else in them moved.
- **Service.** `routes/merge.ts` no longer calls `move_person_cards` before a merge or `return_person_cards` after
  an undo. The plain "more than six cards" message stays.
- **The deploy window.** The database goes first. Until the new service is deployed, the service now live still
  calls the two helpers around the merge. A test proves that order gives the same result.

## Checks

| Check | Result |
| --- | --- |
| Type check | clean |
| Unit, service and database tests | 581 passed, 60 files (was 569 in 59). New: 11 database tests in `test/db/merge-repairs.test.ts`, 1 service test in `test/service/merge.test.ts` |
| Browser tests | 169 passed, run on the final migration |
| Smoke run, real entry under Deno on PostgreSQL | 90 of 90 from source; 90 of 90 from the staged deploy bundle (38 files). Two new checks: a merge that leaves out the kept contact's own number and email, and the undo that gives them back |
| Local schema fingerprint after migration 11 | Only the functions hash changed (`a3fb7f18…`). Columns, constraints, indexes, policies, triggers, row rules and table grants are as after migration 10 |

## Honest notes

1. Three faults were found while re-reading the repair, not by the review, and were fixed the same way (test first,
   seen to fail): after both undos the kept contact kept a number that was never its own; a place on the route
   between the two contacts lost its draft; and when two dropped numbers wanted to come back and only one fitted,
   the one left out could be the main one, which made the undo fail outright.
2. The test for the service version still live during the deploy window passed the first time it ran. It was
   written to prove a property the migration already had.
3. The independent whole-branch review the method asks for was a self-review. No second reviewer read this branch.

## Still open, known

1. If the kept contact and the other contact are both on the same shortlist, the other contact's place and any
   draft there go with the merge and do not come back on undo. This is as designed in 2D.2; it is not repaired here.
2. Merging a contact that was itself the kept side of an earlier merge ends the earlier merge's undo. As designed.
3. "Make this the main card" followed by an undo (review item 4) is a screens fault. It is in repair 3.
4. Merge records that outlive 30 days without a visit, and the remaining minor findings, are in later repairs.
5. Nothing here was checked on the live database or with two members acting at the same moment.

## Deployment

Approved by Felix at 00:10 on 25 December 2026 ("go"). Order: migration 11 to the live database, then the service. No
site upload.

- **Database.** Migration 11 (`merge_repairs`) applied to the live project at 00:13 Lagos, 25 December. The schema
  fingerprint on live then matched the local one item for item: functions `a3fb7f18…`; columns, constraints,
  indexes, policies, triggers, row rules and table grants unchanged from migration 10; 25 tables, 24 policies, 11
  migrations. There were no merge records on live at that moment, so no earlier record needed care.
- **Service.** Felix ran the deploy-service workflow and reported green at 00:14. Version 10 is active, deployed at
  00:14:23 Lagos. All 33 deployed files are identical to `main` by sha256, and the deployed merge route no longer
  calls the two card helpers. From the test site's origin, without signing in: health answers 200; reading people,
  a merge and an undo each answer 401 E13.
- **Site.** Unchanged: the 2E.3 build (`app.1c006420eac644b5.js`, `styles.c8886cde7a92886c.css`).
- **Not done on live.** No merge or undo was carried out with a signed-in account. The repaired behaviour is proven
  on the local database and service only; live was checked for being the same code.
