# Test record: repair 3 (the screens, and one service fix)

25 December 2026. Site and service; no database change, no new notice. The third repair after the independent
review of Stage 2. It covers review items 4, 7, 9, 10, 11, 12, 13 and 14. Every test was written first and seen to
fail on the code as it stood, except where said under "Honest notes".

## What was wrong, and what is now so

| Item | Fault | Now |
| --- | --- | --- |
| 4 | After a merge, "Make this the main card" on a card that came across, then Undo, sent the kept contact's own business details to the other contact. The review suspected it; a test proved it. | The card that steps down no longer takes the promoted card's id. The kept contact keeps its own details through the undo. |
| 7 | "Make this the main card" dropped which numbers and emails were on the promoted card, and blanked the contact's city when that card had none. | The card's own numbers and emails join the contact's. What was on the main card alone stays listed on it when it steps down. The city is kept. Swapping back returns each card to where it began. If a card's number will not fit on a contact that already has six (or four emails), the swap is refused with the reason and nothing changes. |
| 9 | A save in several steps that failed part-way left the contact on the service while the screen said it was not saved. A meeting name with a health or faith word was one way in. "Could not reach CueWho, so nothing was saved" was also said when the answer was merely lost. | The screens check a meeting's event, place and note for those words before anything is sent. If a later step still fails, the screen says "Part of this is saved, and part is not", with the reason; pressing the button again finishes it without a second contact. If the member closes the form instead, the screens read everything again, so the saved contact is in My network. The unreachable message no longer claims nothing was saved. |
| 10 | A new card (the member's own, or "Add as another card") was given a fresh id on every press, so a press after a lost answer looked like a different save and a third press added the card twice. | A new card carries no id from the screen; the service gives it one. A second press replays the first. Much later, with the first attempt forgotten, an identical card is still not added twice. |
| 11 | A "met" line longer than 160 characters, written before release 2A, was cut when its meeting was edited or given a selfie. | The event takes the first 160 characters and all the words are carried into the meeting note. A note of the member's own is kept after them. If the two together would pass 800 characters the edit is refused with the room that is left. |
| 12 | A form opened while a save was still being read back was redrawn: what had been typed was wiped. The review suspected it; a test proved it. | A form opened, or typed in, during the read-back is left exactly as it is. A view that was already open is still redrawn with what was read. |
| 13 | An email in a code could carry `?bcc=`, a subject or a body into the mail link on the contact's card. | An email from a code is taken only when it is a plain address. The mail link on any card is made from the same strict rule, whatever the address's source. |
| 14 | A home address was taken from a code that wrote it with a quoted label holding a colon, or in a phone's own labelled form. | Both are read as home and left behind. A work address written the same ways is still taken. |

## Decisions made in this repair

1. **An address with no type is still taken.** The review counted it as against the rule that a home address is
   never taken. The contact card standard treats an untyped address as a work address, and business card codes
   nearly always write it that way; refusing it would lose most work addresses. The member sees it on the draft
   before saving. This is a judgement, open to being overruled.
2. **After a swap and an undo, the promoted card stays the kept contact's main card.** The member chose it; the
   undo restores only what the member has not since changed.
3. **Email addresses with letters outside a to z, digits and `. _ + ' -` are no longer made into mail links** and
   are not taken from a code. They can still be typed and kept.

## What changed

- **Site.** `personal.js` (main-card swap; new cards without ids; never the same card twice; part-saved message;
  catching up when the form closes; meeting words checked first; read-back redraw rule), `store.js` (marks a save
  that failed after its first step), `api.js` (wording), `qr.js` and `card.js` (plain addresses only; home address
  forms; one rule for mail links).
- **Service.** `routes/meetings.ts` only.

## Checks

| Check | Result |
| --- | --- |
| Type check | clean |
| Unit, service and database tests | 595 passed, 60 files (was 591). New: 3 QR and mail-link tests, 1 meetings test, 1 selfie case |
| Browser tests | 179 passed on the final run (was 169). New file `test/e2e/repair3.spec.ts`, 10 tests |
| Smoke run, real entry under Deno on PostgreSQL | 93 of 93 from source and from the staged bundle (38 files). One new check |
| Production build | `app.a8eea9d28db1dd97.js` (899,483 bytes); styles and reader files unchanged from 2E.3. The words "nothing was saved" are no longer in the script |

## Honest notes

1. **One of my own changes broke an existing test, and the full run caught it.** The first rule for item 12 left any
   changed view alone. That also left the contact's page stale after a merge receipt was closed quickly. The rule
   was narrowed to a form opened or typed in during the read-back; the merge test and the next full run passed.
2. The duplicate-card guard was first written in a way that could never match (the two cards listed their lines in
   a different order). The lost-answer tests passed anyway, because the repeated press was already safe. A test of
   the forgotten-attempt case was then added, and the guard rewritten to compare line by line.
3. The selfie case of item 11 was written after the fix; it was then run against the old code to see it fail.
4. The independent whole-branch review was a self-review.

## Still open, known

1. A part-saved photo step that is refused because photos are switched off will be refused again on a second
   press; the member has to untick the photo. The message says what was refused.
2. Addresses the member types (not from a code) are checked by the older, looser rule; only the link is strict.
3. Nothing here was checked on a real phone. The lost-answer and read-back cases were made with the test browser
   dropping or delaying answers.
4. Review items 15 (restore procedure) and the minor findings remain for repairs 4 and 5.

## Deployment

Approved by Felix at 01:30 on 25 December 2026 ("go"). Order: the service, then the site. No migration.

- **Service.** Merged into `main` (`580289b`). Felix ran the deploy-service workflow and reported green at 01:34.
  Version 12 is active, deployed at 01:34:10 Lagos. All 33 deployed files are identical to `main` by sha256,
  the changed `routes/meetings.ts` among them. From the test site's origin, without signing in: health answers 200;
  reading people and editing a meeting each answer 401 E13.
- **Site.** `cuewho_test_site_repair3_20261225_0126.zip` (sha256 `49a1a888b5549f7a…`), seven files. Felix uploaded it and
  reported done at 01:45. Checked in the built-in browser straight after: the published `index.html` is the built
  one (`a37c986323d59ac2…`, 9,529 bytes) and names `app.a8eea9d28db1dd97.js` and `styles.c8886cde7a92886c.css`; the
  script, the styles and the three reader files it names are each served whole, with the built sizes and hashes.
  The published script holds "Part of this is saved" and no longer holds "nothing was saved". The page opens on
  the sign-in view with no error.
- **Not done on live.** Nothing was done with a signed-in account. The repaired behaviour is proven on the local
  build and service only; live was checked for being the same files.
