# Test record: repair 5, third batch (the screens)

25 December 2026. Site only: no database change, no service change, no new notice. The last of three batches of the
minor findings of the independent review of Stage 2, with the three items the second batch left for the screens.

## What was wrong, and what is now so

| Finding | Now |
|---|---|
| A pasted message with an invisible control character was refused by the service (since the second batch), with nothing the member could find to remove | The screens take such characters out before sending: NUL and the other control characters, and half of a broken character pair. A vertical tab, a form feed and NEL become a space, so words stay apart. Tabs, line ends and emoji are untouched. Done in the one place every request passes through |
| A member whose own role, organisation or card label had a health word was stopped by the screen | They can save it. An identity number is still stopped. The service has had the same rule since the second batch |
| The readable Excel copy did not show what the complete copy holds | A **Merges** sheet lists each merge that can still be undone: the other contact as it was, the kept contact before the merge, the numbers and emails each had, and routes taken out. The About sheet gives the card colour, whether photos are kept, and the notice accepted with its time |
| In an older-format code, a line ending in "=" swallowed the next line whenever any line of the code was written quoted-printable | Only a line that says it is written that way is joined to the next. A link or a picture ending in "=" is whole as it stands |
| Two contacts in one code were blended: the first one's name with both sets of numbers and emails | Only the first contact is read. Nothing of the second is taken |
| Three unusual line-break characters (NEL, line separator, paragraph separator) passed into contact files, where a phone may read each as a new line | In a contact file each becomes the two characters `\n`, like any line break, so no value can start a new line. Read from a code, each is a space |
| A number or email ticked for someone already at the limit (six numbers, four emails) was dropped without a word | The merge stops on the screen where it was ticked and says why. Nothing is saved until it is put right |
| Saving a typed note to someone already saved: choosing the note's spelling of the name did nothing | The name changes. The screens also say "note" where they said "card" |
| "Nothing is lost" on the merge screen | "What moves, and what is left out, is listed here." The screen already listed both |
| The export menu named eight sheets; the workbook has more | It names them all, and says photos are not in any of the files |
| In practice, "Add a voice note" opened a screen for typing | "Add a note", as when signed in |
| Deleting a contact, signed in, spoke of "commitments", "plans" and "free text" | It names what goes: notes, meetings, follow-ups (counted), routes, history, pictures and other cards; shortlists that will read as out of date; and, where there is one, that a contact merged into them goes too and that merge can no longer be undone |
| Seven "On the card" switches in the card editor had the same name to a screen reader | Each says its line: "Role: on the card", and so on. What is seen is unchanged |
| The keyboard was left nowhere after an action redrew the page or a form | It is put on the same control in what is now shown, or else on the form's title or the page. In the numbers editor, removing a row moves it to the next row's Remove or to "Add another"; making one the main moves it to the main field. Choosing which contact to keep stays on that choice |
| Live scan on an iPhone might fail from picture memory (suspected by the review) | Measured here: the scan made 22 picture surfaces in three seconds. It now uses one for the whole scan and gives it back when the scan ends. Whether this was failing on an iPhone is not known; see the notes |

## What changed

`web/src/api.js` (the cleaning), `qr.js`, `owncard.js`, `export.js`, `personal.js`. Five files. No file of the service
or the database is changed: `git diff main -- supabase` is empty.

## Checks

| Check | Result |
|---|---|
| Type check | clean |
| Unit, service and database tests | 622 passed, 64 files (was 612 in 63). Ten new, in `test/web/repair5c.test.ts`; each was seen to fail first. Five older export tests now list the Merges sheet |
| Browser tests | 189 passed (was 179). Ten new, in `test/e2e/repair5c.spec.ts`; eight were seen to fail first. Two passed at once, because their rules were already written test-first as unit tests: a control character in a note, and the Excel copy after a real merge. One older test now expects the new delete wording, one the Merges sheet |
| Removed for a moment, to see the test catch it | The name change from a note, and the keyboard after removing a number: both tests failed, then the code was restored |
| Excel copy against the real service | A merge made through the service, exported, and read back from the workbook: the lines match |
| Smoke run of the service | Not run: no service file changed |
| Production build | `app.5c4a93fd2a4ca4b2.js` (904,692 bytes), `styles.c8886cde7a92886c.css` unchanged. Built after the last browser run. No test sign-in path in it |

## Upload safety

No upload point was added or changed. The selfie, the kept card picture and the contact photo pass through the same
service function as before, and the eleven checks stand as recorded in `repair-2.md`. Check 10 (a deletion date for
photos) is still open, as recorded in the 2B report. The live scan change is not an upload: no frame leaves the phone.

## Honest notes

1. **The iPhone scan is not proved fixed.** The review suspected a failure and I measured the cause it named, in a
   desktop browser. Nobody has run the live scan on an iPhone before or after.
2. **Nothing here was checked on a real phone or with a screen reader.** The switch names and the keyboard focus are
   tested in a desktop browser at phone width.
3. **The keyboard rule finds the control by its words.** Where several buttons on a page have the same words, it
   takes the one in the same position. If the page changed so that there is none, focus goes to the title or the page.
4. **A second card for a contact already at six numbers.** "Add as another card" still keeps the card's numbers on
   that card and does not add them to the contact's own list when it is full. Nothing is lost, but nothing is said.
5. **A code with more than six numbers or four emails.** Only the first six and four are put in the draft, without
   a word. Left as it is.
6. **The screen's own copy keeps a removed control character until the next read.** The service holds the cleaned
   text. It cannot be seen, and the next reload brings the cleaned text back.
7. **An untyped address in a code is still taken**, as decided in repair 3.
8. No second reviewer read this branch.

## Deployment

Approved by Felix at 03:51 on 25 December 2026 ("yes"). One step: the site. No migration and no service deploy.

- **Site.** `cuewho_test_site_repair5c_20261225_0351.zip` (sha256 `793595b11137a1b4…`, 3,827,232 bytes), seven files.
  Merged into `main` (`e2002a3`). The copy in Felix's "Web App" folder has the same sha256. Felix uploaded it and
  reported done at 03:54. Checked in the built-in browser straight after: the published `index.html` is the built
  one (`185aa52fcd86b0ad…`, 9,529 bytes) and names `app.5c4a93fd2a4ca4b2.js` and `styles.c8886cde7a92886c.css`; the
  script (904,692 bytes), the styles and the three reader files it names are each served whole, with the built
  sizes and hashes. The response headers from `.htaccess` are in place (no framing, no indexing, no caching of the
  page). The opening page draws. Nothing was checked signed in.
