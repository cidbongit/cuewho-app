# Release 1C design: take your records away, delete them, and speak a note

23 December 2026 · follows `2026-12-23-stage-1-design.md` (approved) · last release of Stage 1 · target 15 January 2027

## What it is for

Releases 1A and 1B let a member keep a network and ask who to call. Release 1C gives the member control over what
CueWho holds: a copy of everything on request, and deletion of one record or of the whole account. It adds
dictation where it can be done without audio leaving the device, proves the access rules with a test for every
route, and ends Stage 1 with an independent review of all of it.

## What a member can do

| Area | In 1C |
|---|---|
| Delete one record | A person (with their notes, routes, follow-ups and history), one note or detail, one route, one follow-up, one project (its questions and follow-ups stay, detached), one question revision (with its shortlist, drafts and review). Each asks once, says what goes with it, and cannot be undone |
| Delete the account | Type DELETE. Every record goes, the sign-in itself is removed, and every device is signed out. Joining again needs a new invitation |
| Receipt | Every deletion shows a short receipt code and time. The account receipt is shown once on the sign-in page |
| Export | "Everything" as one file (`.json`): people, notes and details, routes, follow-ups, history, projects, questions with their shortlists, drafts and review answers. "People and notes" as a spreadsheet file (`.csv`). No selfies or card images exist in Stage 1 |
| Dictation | On a computer with Chrome or Edge that can recognise speech on the device: "Start speaking" in the note screen. On a phone: the keyboard's own microphone, with a line on the note screen saying so. CueWho receives words, never audio |
| Form guidance | A small information mark beside each form field; a tap or hover says what to enter (Christiana, 23 December) |

## Decisions in this design

1. **Dictation on phones uses the phone's keyboard, not CueWho.** Chrome on Android does not offer on-device speech
   recognition to web pages (Chrome's own notes and the support tables say so as of December 2026). The only in-page
   option there sends audio to the browser maker's service, which the Stage 1 design rules out. The demo's
   "Browser service" choice is removed for signed-in members. The earlier line that on-device dictation works on the
   pilot members' Android phones is withdrawn: what works there is the keyboard microphone, and how the keyboard
   handles audio is the phone's setting, not CueWho's. The note screen and the privacy notice say this.
2. **Export is a direct download, with no link.** The Stage 1 design said "behind a private link that expires".
   Instead the service builds the copy when asked and hands it straight to the signed-in browser. CueWho stores no
   copy, so there is no address to leak and nothing to expire. Stricter than the original line, and simpler.
3. **Export and account deletion need a recent sign-in.** If the last sign-in is more than ten minutes old, CueWho
   asks for a fresh emailed code first. At most three exports an hour.
4. **The service login still cannot delete at will.** It gets no DELETE permission on any table. Deletion goes
   through database functions, one for "one record" and one for "the account", that remove only what the signed-in
   member owns, in one transaction, and write a receipt. The account function also removes the sign-in.
5. **A deletion ledger.** A new table holds, for 35 days, the receipt code, the kind, the opaque id and the time of
   each deletion, and nothing else. It is what lets a restored backup have later deletions applied again before
   anyone signs in. Supabase keeps daily backups for seven days on this plan; the deletion screen says a backup copy
   can exist for up to seven days.
6. **Deleting a person tidies what pointed at them.** Shortlists that used them read as out of date, and their id is
   removed from every question's dismissed, unaided and focus lists.
7. **Another device.** A record deleted on one device and still open on another: the next action there is told it
   is gone, and the screen re-reads.

## Also in this build

From the founders' tests and the release 1B review:

- A shortlist open on a device is re-checked when the tab comes back into view, so an out-of-date draft is not left
  readable until the next change.
- The service repeats the screen's phrase list for questions ("medical diagnosis", "pupil details", "restricted data").
- When a save succeeds but re-reading it fails, the message says it was saved.
- Asking for a sign-in code, going back and asking again no longer skips the one-minute wait.
- Project names: the same limit in the form and the service. Change requests with malformed values are refused.
- The unused read permission on the evidence table is removed.
- Phone text wrapping, once screenshots show where.

## How it is tested before you see it

| Check | What is run |
|---|---|
| Access, every route | One suite built from the service's own route list, so a new route cannot be left out: no sign-in is refused; another member's id answers exactly as a missing one; lists and exports never contain another member's rows; deleting another member's record deletes nothing |
| Access, database | The public roles hold nothing on CueWho's tables; the service login holds no DELETE; the deletion functions refuse without a signed-in account and cannot reach another account's rows |
| Deletion | Each kind removes what it says and nothing else; a second device is told; the next export has none of it; a retried deletion returns the same receipt; the ledger holds no personal text |
| Export | Complete against a seeded account; nothing foreign; refused without a recent sign-in; spreadsheet cells cannot be read as formulas |
| Dictation | On-device only, never the browser's service; cases V-01, V-03, V-06 and V-07 from the pack's register |
| Acceptance cases | A02, A04, A12, E12 to E14, E18, E19, X03 and the cases 1B left part-run (A06, A07, A08), each recorded as passed, failed or not run |
| Independent review | A reviewer who did not build it reads all of Stage 1, including the 23 December patch, with the access rules first |

## What is not in 1C

- Card scan, selfie, imports and uploads (Stage 2). Introductions with two permissions, and Teams (Stage 3).
- A stored, queued export job with states (the pack's E19 in full): the direct download has no queue.
- The restore drill (X12) and the load test (X11). The restore steps are written down; they are not run.
- Analytics (X09). A second, separate Supabase project, which comes before anyone beyond the founders is invited.

## Putting it live

One database migration (the two functions, the ledger, the permission change), the service through the GitHub
deploy step with a fresh seven-day token, and one site zip. Each needs Felix's yes.
