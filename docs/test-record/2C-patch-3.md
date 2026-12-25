# Release 2C, patch 3: the review's repairs and the loose ends

25 December 2026 · branch `tidy-loose-ends` · asked for by Felix at 12:04 ("go ahead with 1234") · **not yet live**

Three things in one release, so there is one migration and one upload:

1. The repairs after the independent review of release 2C (`docs/review/2026-12-25-release-2c-review.md`).
2. Three loose ends already on record: the deploy workflow's tool version; a scanned code with more numbers or emails
   than a contact holds; and the two database items held over from the Stage 2 repairs.
3. Nothing else. The privacy notice is unchanged (`founder-test-2027-05`). No service file is changed.

## What changes for a member

| Before | Now |
|---|---|
| The connections screen offered a search by "name, company or role" and showed "No company or role in the file" under every name, for a file that has had names only since LinkedIn's change of 20 December 2026 | A file with no company or role in any row says "This file holds names only, so you can search by name." and drops the empty line under each name. A file that has them keeps the fuller wording |
| The first screen said to "tick Connections". LinkedIn no longer offers that; the file comes inside a ZIP | It says the file arrives as a ZIP, and to open it and choose Connections.csv. Choosing the ZIP itself is refused with the same instruction |
| A person in the file whose company or role held a word the sensitive-details rule watches for ("Cancer Research", "Mental Health Nurse") could not be opened | The draft opens. The rule still runs at Save, where the words can be changed |
| The "new version" bar covered Save and Cancel at the foot of a form | A form keeps room for it |
| Reload on that bar discarded whatever was typed, or a loaded file, at one press | It asks first: "Reload now? What you have typed will be lost." with Not now and Reload anyway. With nothing to lose it reloads at once |
| A picked contact's number with an extension ("+44 20 7946 0000 x123") became one longer, wrong number | Cut at the extension |
| A scanned code with more than six numbers or four emails lost the extras without a word | The draft says how many were left out |
| After an undone merge, a follow-up closed while the two were one contact went back without its "closed" line | The line goes back with its follow-up |

Not visible to a member: page-like files (HTML, SVG, XML, RTF) are refused by their first bytes; hidden marks that
reorder or pad letters are taken out of names; the deletion ledger's row for a merge now names the contact the merge
went into, and the restore replay follows it; the deploy workflow uses Supabase tool version 3.8.0, not "latest".

## Checks

| Check | Result |
|---|---|
| Type check | clean |
| Unit, service and database tests | 642 passed, 66 files (was 633). Nine new: the left-out count in a code; four in the file reader; three in `test/db/tidy.test.ts`; one in the restore rehearsal |
| Browser tests | 216 passed (was 206). Ten new: two for a scanned code, eight in `test/e2e/review-2c.spec.ts` |
| Smoke run, real entry under Deno on PostgreSQL | 96 of 96 from source and 96 of 96 from the staged bundle (38 files, 208,527 bytes), with migration 13 applied |
| Restore rehearsal | Sixteen lines of the story hold after the replay (three new: merged onward with nothing deleted; merged onward and the last one deleted; merged onward with the second merge undone). Ledger text saved in the old format is still replayed, by the earlier rule |
| Production build | `app.55ce76056942a3c6.js` (913,280 bytes), `styles.62c0d99885441af1.css` (544,349 bytes), made after the last browser run. No test sign-in, reset address or test-only probe in it |

Seen to fail before the fix: the left-out count (unit and browser); the follow-up's history after an undo; the ledger
row naming the kept contact; the two onward-merge lines of the restore story; the extension cut; the page-like
refusal; the hidden marks; and seven of the eight browser tests for the review. The bar over Save and Cancel was
also looked at in a picture before and after.

Not seen to fail first, because they say what must stay as it is: a code that fits says nothing of anything left
out; a follow-up moved off the kept contact before the undo is left alone; both new LinkedIn file shapes are read (the
reader already coped; these guard it); a file with companies keeps the fuller wording.

The test that the file is dropped on close was checked the other way round: with the emptying taken out of the
code it fails (72 rows held instead of 0), and passes with it back.

## Decisions I made, each with what it costs if wrong

1. **Regraded M1 (extension digits) from minor to a repair.** A wrong number saved without a word is a fault a
   member pays for. Cost if wrong: none; the fix is contained.
2. **A number is cut at the first of `x ; , p w # *` or "ext" after its first digit.** A number written with a word
   holding one of those letters after it ("0803 123 4567 work") is cut at the word, which is right. A vanity number
   written in letters would be cut short; none is expected from a phone's contacts.
3. **The two joiners U+200C and U+200D are not stripped** from names, though the reviewer listed them. Some scripts
   and emoji need them. Cost if wrong: a name can still hold an unseen joiner.
4. **A merge row that names no contact (written before migration 13) is replayed by the earlier rule**, which can
   remove a contact merged onward that the member still has. The alternative, leaving it, would bring back a contact
   the member had deleted. Such rows leave the ledger within 35 days.
5. **A merge row that names a contact, where nothing in the ledger says that contact was deleted or merged onward,
   leaves the first contact in place.** Deleting a contact always writes a ledger row, so its absence is evidence.
6. **The ledger gains a column (`keep_id`).** The rule since release 1C was "receipt id, kind, record id and time
   only". It still holds ids and times only, and the service's own login still cannot read it; a test says so.
   Felix agreed to this item in outline ("go ahead with 1234"); it is named here because it changes a written rule.
7. **Supabase tool pinned to 3.8.0.** It has been the stable release since 22 December, before the workflow's first
   run, so it is the version every deploy so far used. That is inferred from the release date, not read from a log:
   the deploy log does not print the version. The next deploy proves it.
8. **The twenty minor findings were not all repaired.** Four were; the rest are listed in the review file with the
   reason. The two that matter before anyone is invited are M15 and M20.

## Not proved

1. A real LinkedIn file. The reader has seen invented files in both new shapes only. Felix's archive is due about
   26 December.
2. Anything on a phone. The bar and the asking state were looked at in a 390 by 844 window on a computer.
3. Migration 13 on the live database. It has run only on the test databases.
4. The pinned tool version, until the next service deploy.
5. No second reviewer has read this branch. The review it answers was of the code before it.

## Deployment

Approved by Felix at 22:25 on 25 December 2026 ("apply migration 13 to the live database, merge `tidy-loose-ends` into
`main` on GitHub, and put the site zip in your "Web App" folder"). Two steps: the migration, then the site. No service
deploy.

- **Migration 13.** Applied at 22:28 (recorded by Supabase as `20261225212822 tidy`, the thirteenth).
  - *Before, read only:* twelve migrations; the ledger had five columns and five rows, one of them a merge; no merge
    was on record; `merge_people` and `undo_merge` had the fingerprints of migrations 11 and 12.
  - *How:* not by sending the 27,000 characters of the file, which would have had to be retyped. A short form
    (`docs/ops/applied/migration-13-as-applied-live.sql`) adds the column and its rule, then changes the two functions
    where they stand. It refuses to run unless each function is exactly as migrations 11 and 12 left it, and unless
    each result has the fingerprint of the function in the file. It was rehearsed first on a test database put back
    to migration 12: text, owner, grants and settings came out identical to a database built from the file, and a
    second run was refused.
  - *After, read only:* the ledger has the sixth column `keep_id` and the rule `keep_id IS NULL OR kind = 'merge'`;
    its five rows are there, none naming a contact; `merge_people` is `491fc09d…` and `undo_merge` is `1445b29c…`,
    the fingerprints of the file's functions; both are still owned by `postgres`, run by `cue_service`, with the
    same search path; the service's login still cannot read the ledger.
- **Site.** `cuewho_test_site_2C_patch3_20261225_2230.zip` (sha256 `9e8189c7e4c795c2…`, 3,830,345 bytes), seven files.
  Merged into `main`. Waiting for Felix to upload it.
