# Stage 2 independent review

24 December 2026, 22:50 to 23:25. Code reviewed: `main` at `99605df` (everything live on test.cuewho.com).

Three reviewers that had not seen the code being written each took one layer: the database and access rules
(migrations 5 to 10), the service (every Stage 2 route) and the screens (`web/src`). They read the code and ran
scratch tests, which they deleted. Nothing was changed. This file was kept out of the public repository until the
serious and important faults in it were fixed. It was added on 25 December 2026, with the status below.

"Proved" means a reviewer ran a test that showed the fault. "Checked by me" means I reproduced it myself as well.
"Suspected" means it was traced through the code but not run.

## The answer in short

- **Another member's records:** no way was found for one member to read, change, move, delete, export or detect
  anything of another member's, at the database, the service or the screens.
- **Text treated as code:** no path was found where text from a card, a QR code, a contact or the service becomes
  HTML, a script or a `javascript:` link.
- **What is wrong:** merge and undo can lose or misplace the member's own data; the photo check can be passed by a
  file that is not a picture; and several smaller faults in saving, in "Make this the main card" and in reading
  QR codes.

## Status at 25 December 2026, 04:00

Everything below this section is the review as it was written on 24 December. Five repairs followed, each tested
first and recorded in `docs/test-record/repair-1.md` to `repair-5c.md`. All are live on test.cuewho.com.

| Finding | Status | Where |
|---|---|---|
| 1. Undo does not give back an unticked number or email | Fixed | Repair 1 |
| 2. Undoing two merges, oldest first | Fixed | Repair 1 |
| 3. A removed duplicate route takes a shortlist place with it | Fixed for that case. **Open:** when both contacts are on the same shortlist, the merged contact's place and draft are lost and undo does not bring them back | Repair 1 |
| 4. "Make this the main card", then Undo | Fixed | Repair 3 |
| 5. A merge keeps a deleted person's route note | Fixed | Repair 1 |
| 6. The merge function alone would delete the other contact's cards | Fixed | Repair 1 |
| 7. "Make this the main card" drops numbers and blanks the city | Fixed | Repair 3 |
| 8. The photo check looks at structure, not at the picture | Fixed: every photo is decoded and written out afresh | Repair 2 |
| 9. A save that fails part-way says nothing was saved | Fixed | Repair 3 |
| 10. A retry after a lost answer can add a card twice | Fixed | Repair 3 |
| 11. A long "met" line is cut to 160 characters | Fixed | Repair 3 |
| 12. A dialog opened while a save is read back is rebuilt | Fixed | Repair 3 |
| 13. An email in a code can carry a hidden Bcc, subject or body | Fixed | Repair 3 |
| 14. A home address is taken from some unusual codes | Fixed for the quoted label and the labelled form. **Left as it is:** an address with no type is still taken | Repair 3 |
| 15. The restore procedure is out of date | Rewritten, with a rehearsal test and a drill on a real PostgreSQL. **Open:** the real restore through the Supabase dashboard has not been rehearsed | Repair 4 |

Minor findings:

- **Database:** all seven fixed (repair 5a). The daily clear-out job ran for the first time at 03:17 on 25 December.
  The locks in the replace-all functions are in place but were not raced.
- **Service:** fixed (repair 5b), except these. **Left as it is:** two opposite routes after a merge. **Open:** a
  closed follow-up is split from its history by an undo (held for the next database change); the review named
  three writes that ignore the archived rule and two were identified and fixed. The upload and export limits now
  hold a row lock while counting; two requests at once were not tested. On the live address a badly written path is
  answered by Supabase's front door (400) before it reaches the service.
- **Screens:** fixed (repair 5c). The live scan now uses one picture surface for the whole scan; whether it was
  failing on an iPhone, and whether it is now right there, is not known.

Found during the repairs, and still open:

- A contact merged into a second, which was then merged into a third, since a backup was taken, is removed by the
  restore replay. Fixing it needs the deletion ledger to record which contact a merge went into.
- Merging a contact that other contacts were merged into ends the undo of those earlier merges. The merge screen
  says so before the member confirms.
- Photos stored before repair 2 were not rewritten.
- No second reviewer has read any repair branch.

Of "Not checked by anyone" below: the live database and service are now compared with the tested code at every
deploy, by a schema fingerprint and by the checksum of each deployed file. True simultaneous requests, a real phone,
a screen reader and the Stage 1 screens are still unchecked.

## Serious: the member's own data lost in ordinary use

1. **Undo does not give back a number or email unticked on the merge screen.** Merge two contacts, untick one of
   the kept contact's own numbers or emails, press Undo: the kept contact is left without it. In my own run the
   kept contact had no number and no email afterwards. Proved; checked by me. Live since release 2D.2.
   (`undo_merge`, migration 8.)

## Important

Merge and undo:

2. **Undoing two merges into one contact, oldest first, loses or misplaces data.** Three proved cases: a number the
   two merged contacts shared leaves the kept contact; a route ends on the wrong contact; a contact photo is lost.
   Undoing newest first is correct.
3. **A merge that removes a duplicate route also removes a shortlist place that used it, with its drafted
   message, and undo does not bring them back.** Proved.
4. **"Make this the main card" then Undo of a merge can send the kept contact's own business details to the other
   contact.** The demoted main card reuses the id of a card that came across in the merge. Suspected; the trace is
   convincing. Introduced tonight in 2E.3.
5. **A merge keeps a deleted person's route note.** If a third contact is deleted after a merge, the note about a
   route to them stays inside the merge record for up to 30 days, or longer if the member does not return. Proved.
6. **The merge function on its own would delete the other contact's cards.** The service calls the card move
   first, so nothing is lost today, but the database no longer protects this by itself. Proved.

"Make this the main card" (2E.3):

7. **It drops which numbers and emails were on the promoted card, and blanks the contact's city when that card has
   none.** The numbers normally remain on the contact; they are lost outright only for a contact already at six
   numbers or four emails. Proved.

Photos:

8. **The photo check looks at structure, not at whether there is a picture.** A file built like a JPEG with a web
   page inside and no picture was stored as a contact photo. It is only ever returned to its owner, inside the
   app's data, never as a page. The 2B upload safety report marked checks 1, 4 and 8 as passing; for a file wrapped
   this way they do not hold. Proved; checked by me.

Saving:

9. **A save in several steps that fails part-way leaves the contact saved while the screen says it was not.** For
   a new scanned contact with a meeting and a kept picture, a failure at step two or three leaves the person on
   the service; the screen can say "nothing was saved", and the contact is missing from My network until a reload.
   One trigger is a meeting name with a health or faith word, which the screens accept and the service refuses.
   Proved.
10. **A retry after a lost answer can add a card twice.** For a new card of the member's own, or "Add as another
    card", a third press after a lost answer adds a second copy. Proved for the mechanism.
11. **A long "met" line is cut to 160 characters when its meeting is edited.** Proved.
12. **A dialog opened while a save is being read back is rebuilt.** A camera can be left on behind a blank view,
    and text typed in that moment is wiped. Suspected.

QR codes:

13. **An email in a crafted code can carry a hidden Bcc, subject or body into the mail link.** The member would
    have to miss the odd address on the review screen. Proved for the reading; the link by trace.
14. **A home address is taken from some unusual codes,** against the rule that it never is: an address with a
    quoted label before its type, Apple's labelled form, and any address with no type. Standard home addresses are
    refused correctly. Proved.

Operations:

15. **The restore procedure is out of date.** Since 2D.2 the deletion ledger also holds merge and undo rows.
    Following `docs/ops/restore.md` as written against a backup would delete contacts the member never deleted.
    The restore drill has never been run. Proved for the check that would fail.

## Minor

Database: the checks on a contact's other cards are weaker than the limits state (empty entries, several numbers
in one entry); the list of switched-off lines on a member's card has no size limit; the service login could file a
photo under a merge directly; the photos switch is not enforced by the database; no locking in the replace-all
functions; merge records outlive 30 days when the member does not open the app; a contact marked "Do not contact"
after a merge is restored as active by undo.

Service: some bad inputs answer with a server error where a plain refusal is due (a NUL character, a broken
character, the same card id twice, a malformed address in the path); control characters are stored; a member whose
own role or organisation has a health word cannot save their card; the export leaves out a few fields (card
colour, the notice accepted, parts of a merged contact); a merge can leave two opposite routes; three writes ignore
the archived rule; a closed follow-up is split from its history by an undo; the limits on photo uploads and exports
can be exceeded by simultaneous requests (reasoned, not proved); other cards and the merge are not behind the
notice check.

Screens: line breaks inside some older-format codes swallow the next line; two contacts in one code are blended;
three unusual line-break characters pass into contact files; ticked numbers past the limit are dropped without a
word; the name choice is ignored when merging from a typed note; several wordings do not match what happens ("Nothing
is lost" on merge, the export menu's list, "Add a voice note" in practice, the delete-contact text); seven
checkboxes in the card editor share one name; focus is lost after some actions; a possible failure of live scanning
on iPhone from canvas memory (suspected).

## Found sound

- Every Stage 2 table has row rules forced on, with one owner rule; every write function is scoped to the calling
  account, has a fixed search path and can be run by the service login only. The service login has no delete right
  anywhere.
- Every cross-member attempt was refused or changed nothing, at all three layers.
- No request text reaches SQL except as a bound value. Receipts hold only ids, versions, codes and dates. Logs hold
  one line a request with nothing personal.
- Ordinary photos have their location, camera details and comments removed; size and pixel limits hold in the
  service and again in the table; consent must be given each time.
- The member's own card file and code hold only the lines switched on. A contact file holds no notes and no photo.
- Links from a code are never fetched; phone, WhatsApp and map links are built safely; the page allows no
  third-party scripts, fonts or images.

## Not checked by anyone

- The live database and service themselves: every test ran on the in-process test database.
- True simultaneous requests.
- Anything in a real browser or on a real phone: the screens review was by reading and unit tests only.
- The Stage 1 screens and routes, beyond their use as context.

## Proposed order of repair

1. Patch 1, merge and undo: items 1, 2, 3, 4, 5, 6 (database, service).
2. Patch 2, the photo check: item 8, with the upload safety report corrected.
3. Patch 3, screens: items 7, 9, 10, 12, 13, 14, and item 11 in the service.
4. The restore procedure, item 15, and a restore drill.
5. The minor findings, taken in batches.
