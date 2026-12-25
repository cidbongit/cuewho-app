# Test record: release 2C, patch 1 (a page left open across a release)

25 December 2026. Site only: no database change, no service change, no new notice.

## What happened

Release 2C changed the privacy notice. The service went live at 07:01 and the site at 07:03. Between 07:10 and
07:13 a founder's phone (Samsung Internet) sent five acceptances of the notice and the service refused each one
(422). He reported that the notice screen would not let him go on and sent him round to sign in again.

## Cause

His phone was running the page it had loaded before the upload. That page was built with the older notice version,
which the service no longer takes, so it could never be accepted from there.

Evidence: the service's log for those requests (five refusals on `account.notice`, from one phone); the published
script, which sends the new version; the same code accepting it in the tests; the site's own page not being cached
by the host (`x-hcdn-cache-status: DYNAMIC`). And the confirmation: after he opened the site afresh, the log shows
`account.notice` answered 200 at 07:19:05 and his records loading straight after.

Two faults let an old page become a dead end:

1. **The "new version" bar could not be seen or pressed.** It sits on the page, and an open form covers the page
   and everything on it. An old page after a notice change always has the notice form open.
2. **The old page offered a notice it could not have accepted**, and when refused it repeated the service's words
   ("Read and accept the current notice") with nothing about the page being out of date.

I had recorded that a founder opening the old site between the two deploy steps could not accept, and wrote that it
would end when the new site was uploaded. That was incomplete: a page already open keeps its script until reloaded.

## What changed

| | |
|---|---|
| The bar | While a form is open the bar is put on the form, at its foot, where it can be seen and pressed. When the forms close it goes back to the page. A form redraws by replacing its contents; the bar is put back each time |
| A page that is out of date, at the notice | Before showing the notice, the page asks whether a different build is published. If so it shows "CueWho has been updated", with Reload, and does not offer its older notice |
| An acceptance that is refused | An out-of-date page says so and offers Reload. A current page adds "CueWho may be part-way through an update. Try again in a few minutes." |
| Asking outright | `watchVersion` gains `stale()`: asks now, without waiting its minute; an unreadable page, an error or no network means "no" |

Files: `web/src/version.js`, `main.js`, `personal.js`, `styles.css`.

## Checks

| Check | Result |
|---|---|
| Type check | clean |
| Unit, service and database tests | 633 passed, 65 files (was 631). Two new, in `test/web/version.test.ts`, seen to fail first |
| Browser tests | 200 passed (was 197). Three new, in `test/e2e/new-version.spec.ts`, each seen to fail first for the fault it names |
| Looked at | The bar on a form at phone width and on the desktop drawer: at the foot, inside the screen, clear of the title and Close |
| Smoke run of the service | Not run: no service file changed |
| Production build | `app.956e31758347b4a5.js` (911,026 bytes), `styles.c3a088d2a783e1c7.css` (543,910 bytes). Built after the last browser run. No test sign-in path in it |

## Honest notes

1. **This protects pages loaded from this build onward.** A page still open from an earlier build has neither fix.
   It will see the bar only if no form is open, and otherwise needs a reload by hand.
2. **The order of a release that changes the notice should be site first, then service.** The new site works with
   the old service (the member's notice is still current there), so nobody is blocked in between. The order used
   until now, service then site, is what opened the window. To be used from the next notice change.
3. **"Not now" on either screen signs the member out**, as before. That is the "sign in again" he saw.
4. Not checked on a phone. No second reviewer read this branch.

## Deployment

Approved by Felix at 07:34 on 25 December 2026 ("yes"). One step: the site.

- **Site.** `cuewho_test_site_2C_patch1_20261225_0734.zip` (sha256 `440a17f7331c2b04…`, 3,829,253 bytes), seven files.
  Merged into `main` (`f291933`); the copy in Felix's "Web App" folder has the same sha256. Felix uploaded it and
  reported done at 07:37. Checked in the built-in browser straight after: the published `index.html` is the built
  one (`72ec6ec80cf9a8d3…`, 9,529 bytes), the same at `/` and at `/index.html`, and names
  `app.956e31758347b4a5.js` and `styles.c3a088d2a783e1c7.css`; the script (911,026 bytes), the styles (543,910
  bytes) and the three reader files are each served whole, with the hashes of the files in the zip. The script
  holds both fixes. The `.htaccess` headers are in place and the opening page draws. Nothing was checked signed in.

## Correction, 25 December 2026

This record said that uploading the site before deploying the service would leave nobody blocked when the notice
changes. The review of release 2C showed that is not so: either order leaves members unable to accept the notice for
the minutes between the two steps. See the last section of `docs/review/2026-12-25-release-2c-review.md`.
