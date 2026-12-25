# Test record: release 2C, patch 2 (where the picker is, and two faults after a save)

25 December 2026. Site only: no database change, no service change, no new notice.

## What is in it

| | |
|---|---|
| **Where the picker is** | At 07:40 Felix's phone (Samsung Internet 31) showed no "Pick from phone contacts". That browser has no contact picker, so the row is rightly absent. An Android browser other than Chrome with no picker now shows one line under "Someone you already know": "To pick from your phone's contacts, open CueWho in Chrome." Not shown in Chrome, on an iPhone or on a computer |
| **A field the member has just tapped is no longer redrawn from under them** | After a save the screens read the records back, and when that finished the open form was redrawn unless the member had typed. If they had only put the cursor in a field, the redraw moved the keyboard to the form's title and what they typed next went nowhere. The form is now left alone once the cursor is in one of its fields |
| **After a save, the keyboard goes back to the control that was pressed** | Repair 5c meant to do this. In the save path it used the wrong variable (one with the same name, declared a few lines above), so the keyboard always went to the form's title or the page. Corrected |

## How the two faults were found

Running every browser test for the hint, one test of the connections file failed once. It was not put down to
chance. Run 25 times it failed once; run 60 times, three times. Each time the second person picked was the first
person again. A trace of the page showed why: the test set the search box just as the read-back finished; the form
was redrawn, the keyboard went to the title, and the text the test then "typed" was lost. The list still showed the
first search, so the tap opened the first person.

A member can do the same: save someone from the file, tap the search box within the half second the read-back
takes on a phone, and lose the keyboard. Reading the code for that fault showed the second one.

## Checks

| Check | Result |
|---|---|
| Type check | clean |
| Unit, service and database tests | 633 passed, 65 files (unchanged) |
| Browser tests | 206 passed (was 200). Six new: four for the hint (one seen to fail first; the other three say where it must not appear, and passed before and after), two in `test/e2e/patch-2c-2.spec.ts` for the faults, each seen to fail first for the fault it names |
| The test that had failed | 75 runs in a row, all passed |
| Smoke run of the service | Not run: no service file changed |
| Production build | `app.8dc3f28d8aec3ff3.js` (911,492 bytes), `styles.e1501348478d2af8.css` (543,925 bytes). Built after the last browser run. No test sign-in path and no tracing lines in it |

## Honest notes

1. **The picker itself is still not proved on a phone.** Chrome on Android is where it should be. Not yet tried there.
2. **The hint goes by the browser's name.** Samsung Internet, Firefox, Opera, Edge, UC, Mi and Huawei browsers on
   Android are named. Another Android browser without a picker shows neither the row nor the hint.
3. **A form left alone is not refreshed from the read-back.** It shows what the save itself drew, which is the same
   in every case I know of. It is refreshed the next time it is drawn.
4. **75 clean runs do not prove the first fault gone**; at the old rate about one run of 75 in twenty would be clean
   by chance. The direct test of the fault is the evidence: it failed before and passes now.
5. Not checked on a phone. No second reviewer read this branch.

## Deployment

Approved by Felix at 08:50 on 25 December 2026 ("YES"). One step: the site.

- **Site.** `cuewho_test_site_2C_patch2_20261225_0850.zip` (sha256 `cc3bae3a051ff0d0…`, 3,829,474 bytes), seven files.
  Merged into `main`. Felix uploaded it and said "DONE" at 08:53.
  Checked at 08:54 from the built-in browser: `index.html` and the five files it and the app name
  (`app.8dc3f28d8aec3ff3.js`, `styles.e1501348478d2af8.css`, the three reader files) are byte-for-byte
  the files in the zip (sha256 of each compared). The page loads the new app file. Headers unchanged:
  `X-Frame-Options: DENY`, `noindex, nofollow`, `no-cache, must-revalidate`, `nosniff`.

**Closed.** Not checked on live: anything signed in, and the hint on a real Samsung phone.

## On Felix's phone, 09:20

Felix was asked to check two things on his phone (Samsung, Android 10) and answered "done" to both, reporting no
fault and sending no screenshot:

1. Samsung Internet: the line "To pick from your phone's contacts, open CueWho in Chrome." shows in Quick capture.
2. Chrome on the same phone, signed in: "Pick from phone contacts" shows, and the hint does not.

This is his word that the checks were done, not something I saw. He did not say what he chose in the picker or
whether he saved the person. "Search your connections file" with a real LinkedIn file: "not done".
