# Independent review of release 2C and its two patches

25 December 2026 · range `8444edf..c397156` on `main` (release 2C, patch 1, patch 2) · read by a reviewer that did not
build the work and was given the design, the plan, the three test records and the standing privacy rules, not the
build conversation. The reviewer read the code from a separate checkout, ran no test suite and no build, and ran four
small read-only scripts against the file reader and the sensitive-words list. "Proved" below means one of those
scripts printed it; "read" means it was inferred from the code.

## Status at 25 December 2026, 14:30

The reviewer found no privacy leak, no way to put a file's text on screen as a page, and no save without review. It
found four things that should be fixed and twenty smaller ones. The four, and four of the smaller ones, are repaired
on branch `tidy-loose-ends` (not yet live). The rest are listed with what was decided.

| Finding | Status |
|---|---|
| I1. The connections screen promises a search by company or role; LinkedIn's file has carried names only since 20 December 2026 | **Repaired.** A file with no company or role in any row is searched by name and says so. Both new file shapes are in the unit tests; one browser test. The first screen now says the file arrives as a ZIP. **Open, for Felix:** whether to show "Connected on" in the list so two people of the same name can be told apart (the design leaves it out) |
| I2. The "new version" bar sits on a form's Save and Cancel, and its Reload discards typing without asking | **Repaired.** Seen in a picture first: the bar covered both buttons. A form now keeps room for the bar. Reload asks first when a form holds typing or a connections file is loaded |
| I3. A file row whose company or role holds a word the sensitive-details rule watches for could not be opened, and the message said to remove something that could not be removed | **Repaired.** A row always opens as a draft. The rule runs at Save, where the words can be changed |
| I4. The test for "closing drops the file" could not fail | **Repaired.** A test-only count of the rows the screen holds, read after Done, after the X on a draft and after a sign-out or idle lock. Taking the emptying out makes it fail (72 instead of 0). It also looks in the two other kinds of browser storage |
| M1. A phone number with an extension was run together into a longer, wrong number that passed the Save check | **Repaired** (regraded as important: a wrong number saved without a word). Cut at the extension. A "number" with no digit is counted as left out |
| M5. A page, a drawing or a formatted document passed the byte check and was refused only for its columns | **Repaired.** Refused by how it opens |
| M6. Hidden marks that reorder or pad letters were kept in names | **Repaired.** Direction overrides, zero-width spaces, soft hyphens and floods of accents are taken out. The two joiners some scripts need are left |
| M12. The refusal of a ZIP did not say what to do | **Repaired.** It says to open the ZIP and choose Connections.csv |
| M2. A late or doubled answer from the phone's picker | Not repaired. Small; the draft opens over whatever form is then on top |
| M3. Browsers the Chrome hint misses (in-app browsers, DuckDuckGo, Opera Mini, Samsung Internet in desktop mode) | Not repaired. They show neither the picker nor the hint |
| M4. No cap on rows, no "Reading" line, the read blocks the screen | Not repaired. Half a second for 47,000 real rows on a computer; a made-up file of 1.3 million two-letter rows took two seconds and 374 MB |
| M7. "Ignores accents" does not cover ø, ł, ß, ı or an apostrophe | Not repaired |
| M8. A file re-saved with semicolons or tabs, or as UTF-16, is refused with a message that does not fit | Not repaired |
| M9. Opening a possible duplicate, or X on a draft, drops the loaded file without warning | Not repaired |
| M10. Work repeated on every keystroke | Not repaired |
| M11. A screen reader is not told the result count or "no one matches" | Not repaired |
| M13. The file stays in memory while the tab is in the background | Not repaired. It is dropped by the 30-minute idle lock |
| M14. The out-of-date check has no time limit | Not repaired |
| M15. An out-of-date page that creates an account meets the old dead end | Not repaired. No effect on the two founders. **Before anyone is invited** |
| M16. If Reload brings back the same old page, the "updated" message repeats | Not repaired |
| M17. The toast and the bar share the foot of a form | Not repaired |
| M18. After a save, the keyboard can land on a like-named button elsewhere | Not repaired |
| M19. Two tests in patch 2 use fixed waits | Not repaired |
| M20. Two paragraphs of the privacy notice disagree about the phone's contacts | Not repaired: changing the notice means a new version and both founders accepting again. Held for the pilot notice |

## Statements in the test records that the review did not find supported

1. **2C record, "no emptying on close failed three browser tests".** At the reviewed commit no assertion could fail
   for that change. Corrected by I4 above.
2. **2C upload table, check 1 "Pass".** True for the listed file kinds only. Corrected by M5.
3. **2C checks 7 and 10, "emptied when the screen closes".** Supported by reading, by no test. Corrected by I4.
4. **The design's "a 5 MB file" for the reader.** There is no such unit test; the largest is 20,000 rows.
5. **2C record, "Nothing is sent".** The test watches writes to the service only. Reading the code supports the claim.
6. **"Searching ignores case and accents".** Partly true (M7).
7. **2C record, note 2** describes the seven-column file as current. Out of date since 20 December (I1).
8. **Patch 1 record, "site first, then service, and nobody is blocked in between".** Not so. The service accepts
   only its own notice version, so a new site in front of an old service refuses every acceptance until the service
   follows. Either order leaves a gap of the minutes between the two steps. The record is corrected below.
9. **Patch 1, "clear of the title and Close".** It said nothing of the form's own buttons, which were covered (I2).
10. **Patch 2 record, "the same in every case I know of".** Unproven; the reviewer found no counter-case.

## What the reviewer set aside, and what was decided

- Whether LinkedIn's export changed: taken as given. Felix's own screen on 25 December shows LinkedIn's notice of it.
- Layout at phone width, and picker behaviour on real phones: the reviewer could not render or hold a phone. The
  overlap in I2 was then confirmed in a picture; Felix reported the picker working in Chrome on Android.
- Test counts and deployment claims: not re-run, as instructed.
- Whether both features stay on for every member: Felix's decision, to be made again before anyone is invited.
- The sensitive-words rule refusing ordinary employer names ("Cancer Research", "Mental Health Nurse"): by design in
  that rule; only the dead end on the list was in scope. It stands, and a draft with such a word still has to be
  reworded before it saves.
- The same-first-name duplicate warning firing more often on name-only rows: as it was.
- Zip and Excel files, other networks, more than one person at a time: outside the design.

## A release that changes the privacy notice

Both orders leave members unable to accept the notice for the minutes between the two steps: service first, an old
page offers a version the service no longer takes; site first, the new page offers one the service does not take yet.
With two founders the answer is to do the two steps back to back, in either order, and reload. Before the pilot the
service should take the coming version as well as the current one for the length of a changeover, so the site can go
first and nobody waits. That is not built.
