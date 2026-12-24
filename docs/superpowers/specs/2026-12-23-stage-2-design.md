# CueWho Stage 2 design: the card, the meeting, the selfie, and people you bring in

23 December 2026 · follows `2026-12-23-stage-1-design.md` (approved; Stage 1 is live on test.cuewho.com) · approved
by Felix Alaita at 18:59 Lagos time on 23 December 2026 ("approved")

## What it is for

Stage 1 keeps a network and answers "who should I call first?". Every person in it was typed, pasted or dictated.
Stage 2 is for the moment a relationship starts: at an event you photograph the card you were handed, correct the
draft, record how you met, and can keep a selfie with the person so the first meeting stays vivid (Felix, 23
December). It also lets a member bring in someone they already know from their phone's contacts or a LinkedIn
connections file, one reviewed person at a time.

Goals: a card becomes a correct contact in under a minute on a phone; a meeting and its photo sit on the person's
page; no picture of a card and no contacts file ever reaches the service; the selfie passes every one of the eleven
upload safety checks.

Not goals: importing many people at once, reading a whole address book, recognising faces, keeping card pictures,
any AI or outside reading service. Introductions and Teams remain Stage 3.

Would make it a failure even if it works: a selfie reachable by anyone but its owner; a photo saved without the
consent tick; a card or import counting as evidence that someone can help with a project.

## What a member can do

| Area | In Stage 2 |
|---|---|
| Scan a card | Capture, then "Scan a card". The rear camera, or a photo already on the phone. Rotate, trim, sharpen, read again. The draft shows name, organisation, role, phone, email, website, work address and city; every field can be corrected before saving. The usual duplicate warning and sensitive-detail check apply |
| If the camera is refused | Choose a photo, paste the card's text, or type. Nothing depends on the camera |
| How you met | Event, place, date and a private note, saved with the person. A person can have several ("Met again"). A date in the future is refused |
| Meeting selfie | Optional, on a meeting. Front camera or a chosen photo. It saves only with the tick "Everyone in this photo is an adult and agreed to me keeping it". Remove it at any time; the meeting stays |
| Pick from phone contacts | Where the phone offers it: the phone's own picker opens, you choose one contact, and CueWho receives that one name, number and email as a draft to review. CueWho never sees the rest of the address book. Hidden where the phone does not offer it |
| Connections file | Choose your LinkedIn connections file. It is read on the phone. Search it by name, company or role, pick one person, review, save. Repeat as often as you like. The file is never sent, and is dropped when you close the screen |
| Where a person came from | Each person records typed, card, phone or file. It is shown on their page and never used for matching |
| Delete | A meeting (with its photo), or the photo alone, each with a receipt. Deleting a person or the account takes their meetings and photos too |
| Export | The workbook gains a Meetings sheet and the new person fields. It says how many photos are held; photos themselves are not in any export, as decided for the demo |

## Decisions in this design

1. **Connections file: search all of it, save one at a time (Felix chose this, 23 December).** The demo previewed 30
   rows. A real file has hundreds or thousands, so the whole file is searchable, up to 5 MB.
2. **The card picture never leaves the phone.** It is read by the demo's reader (Tesseract, open source) running on
   the phone, and discarded when the screen closes. The service has no route that accepts a card picture.
3. **A selfie is kept until its owner removes it.** It goes when the photo, the meeting, the person or the account
   is deleted; backups clear within seven days, as for every other deletion. There is no fixed expiry, because the
   photo is a keepsake. This is my proposal for the "deletion date" check; say if you want a time limit as well.
4. **Photos are switched on per account, and are off by default.** On for the two founders. The validation plan
   leaves photos out of live research, so pilot members do not get them unless you decide otherwise.
5. **A card, a phone contact or a file row is never evidence.** A person brought in this way can be shortlisted only
   after the member adds and approves a note, exactly as today.
6. **The privacy notice changes, so both founders accept it again.** It gains photos, the phone picker and the file.
   New version `founder-test-2027-01`; the next sign-in shows it before the notebook opens.
7. **Three releases, each with its own test record:** 2A the card and the meeting (no upload); 2B the selfie; 2C the
   phone picker, the connections file, the access tests for all of Stage 2, the upload safety report and the
   independent review. Targets 6, 11 and 15 January 2027, ahead of validation Day 1 on 18 January.

## Approaches

**Where selfies are kept**

| Approach | Trade-off | Verdict |
|---|---|---|
| In the CueWho database, served only by the service to the signed-in owner | Same row rules, deletion and access tests as every Stage 1 record; no link exists to leak. About 100 KB a photo is fine for the pilot; a large membership would move photos to file storage behind the same route | Chosen (my pick; Felix has left build choices to me) |
| Private storage bucket, through the service | Better at large scale. The service would need a storage key far more powerful than its present restricted login, and the local access tests cannot exercise it | Later, if volume needs it |
| Phone uploads straight to a bucket | Fastest to build. Breaks the rule that every private read and write passes through the service | Rejected |

**How a card is read**

| Approach | Trade-off | Verdict |
|---|---|---|
| The demo's reader on the phone, as three files fetched the first time Scan is opened (about 3 MB, then kept by the browser) | The picture stays on the phone. Accuracy on real Nigerian cards is unproven | Chosen |
| The phone's built-in text reading | Nothing to download, but most phones do not offer it to web pages | Rejected |
| A cloud reader | Most accurate. The picture would go to an outside service | Rejected by the no-outside-service rule |

## How it is built

- **Records.** `people` gains website, work address (240 characters each) and source. A new `meetings` table holds
  person, date, event, place and note. A new `photos` table holds the picture bytes, its size and dimensions, the
  notice version and the time consent was ticked; each photo belongs to exactly one meeting, so a photo without a
  meeting cannot exist. Both tables carry the owner row rule and are forced, like every Stage 1 table. The demo
  keeps a meeting as a history line; the service gives it its own table and the screens read it the same way.
- **Routes.** Create, edit and read meetings; put, fetch and remove a meeting's photo. Photo upload has its own size
  limit; every other route keeps the present 16 KB limit. A meeting and its photo are saved in one step or not at
  all. Fetching a photo returns the bytes to the signed-in owner with "do not store" headers; the screen shows it
  from memory. `accounts` gains the photos switch.
- **Deletion.** The service login still cannot delete. The existing erase function learns two kinds, meeting and
  photo, with ledger receipts as in release 1C.
- **Site.** The reader's three files are added to the site, named by their content. The page's security policy is
  widened by exactly two things: permission to run the reader, and the camera for this site only. The reader's
  licence notice ships with it.
- **Phone-only work.** The card picture, the contacts picker result and the connections file exist only in the
  page's memory. None is written to browser storage.

## Upload safety: the eleven checks

The selfie is the only file the service accepts.

| Check | Selfie |
|---|---|
| 1. Real type from the bytes | The service accepts JPEG only and reads the file's own structure, start to end. The label sent with it is ignored |
| 2. Random name | Stored under a random id. No file name is kept |
| 3. Outside the app server | In the database in London. Nothing is written to the Hostinger site |
| 4. Re-save | The phone redraws the picture as a new JPEG, at most 1024 px. The service then rebuilds the file keeping only the picture parts: location, camera details, comments and anything after the end are dropped |
| 5. Size limit | 300 KB and 200 to 1280 px a side, in the browser, in the service and as a database rule |
| 6. On the server | Checks 1, 4, 5, 8 and 11 run in the service whatever the page did; tested by calling the service directly |
| 7. Private | No link exists. Only the signed-in owner can fetch a photo, through the service, under the row rule |
| 8. No SVG or HTML | JPEG only. Served as a JPEG with type-guessing off |
| 9. Virus scan | Not applicable: not a document, and rebuilt on arrival |
| 10. Deletion date | Decision 3 |
| 11. Upload rate | 10 photos an hour and 40 a day per account |

The card picture and the connections file never reach the service, so they are not uploads. On the phone they are
still limited: pictures over 12 MB, SVG and unreadable files are refused with a clear message; the connections file
must be text under 5 MB with first-name and last-name columns, and its contents are only ever shown as text.

## How it is tested before you see it

- **Access.** Every new route joins the two-account suite: one account cannot read, change, fetch or delete the
  other's meetings or photos, and a refusal reveals nothing.
- **Upload bypass, by direct calls.** A PNG, an SVG and a web page labelled as JPEG; an oversized file; a
  cut-short file; a file with data after its end; a photo carrying a planted location, fetched back and checked
  clean; no consent; photos switched off; the eleventh photo in an hour.
- **Card reading.** The pack's synthetic cards with their answer key (cases C-01 to C-06): extra, missing and
  changed characters are counted and recorded, including two Nigerian phone formats. Real cards can only be judged
  by the founders on their phones; the test record will say so.
- **Deletion.** A photo removed on one device is gone on another and cannot be fetched again (case C-08).
- **Phones.** Android first, on Samsung Internet and Chrome, then iPhone.
- **Review.** A reviewer who did not build it reads all of Stage 2 before 2C is offered. The upload safety report
  goes to Felix as a table.

## What I do not know yet

- How well the reader copes with real cards: glossy stock, logos, two languages, small type.
- Whether the phone contacts picker is offered on the founders' phones. It should be on Android Chrome; iPhones
  mostly do not offer it.
- Whether the hosted service accepts a 300 KB request comfortably. If not, the limit drops and the photo is made
  smaller on the phone.

## Calls I made (correct any of them)

- **The service rebuilds the photo file but does not redraw the picture itself.** Redrawing on the server needs an
  image library in the service. If wrong: data hidden inside the picture itself would survive, though it is only
  ever served back to its own owner as a JPEG.
- **No "save photo to phone" button and no photos in exports.** Say if you want either.
- **One side of a card per scan.** A second side is a second scan into the same draft.
- **This design was checked by me reading it as a builder, not by a second reader.**

## What approval covers

Approving this approves the Stage 2 scope, decisions 1 to 7, the two build choices and the eleven-check plan. It
does not approve applying anything to the live database or site; each release asks for that separately, as before.

## Amendment 1, 24 December 2026: keep a picture of the card (for release 2B)

Status: **approved by Felix at 12:29 Lagos time on 24 December 2026 ("2B approved"); not built.** Asked for by Felix ("add it to the 2B design") after
testing real cards.

**Why.** The card itself is the best record of what it says. A kept picture covers the reader's mistakes on busy
cards, and a two-sided card is simply two pictures.

**What changes.** Decision 2 said the card picture never leaves the phone. It becomes: the card is still read on
the phone, and its picture is sent and kept only when the member ticks "Keep a picture of this card".

| Point | Proposal |
|---|---|
| Choice | A tick on the draft, off by default, each time. Under it: "The picture is kept as it is. CueWho cannot check what is printed or written on it." |
| What is kept | A small copy made on the phone: at most 800 px on the long side and 120 KB. Up to two per person (front and back) |
| Where it shows | On the person's page; tap to enlarge. Nowhere else |
| Removing it | Either picture alone, with a receipt. Both go when the person or the account is deleted; backups clear within seven days |
| Never | Read by the service, used to find people, face-matched, or put in an export |
| Who has it | The per-account photos switch (decision 4) covers card pictures too: on for the two founders, off for pilot members unless Felix decides otherwise |
| Upload safety | The same eleven checks as the selfie, on the same route and storage. Card pictures count toward the same hourly and daily limits |
| Privacy notice | The 2B notice version says a card picture is kept only when chosen, and that "only what you confirm is saved" does not cover what is printed on a kept picture |

**What it costs.** The sensitive-detail check cannot read a picture, so a kept card can hold something the check
would have refused as text (a home address, a handwritten note). The tick being off by default, and the line under
it, are the mitigation. The service gains its first route that accepts a card picture.

**Build note.** The `photos` table planned for 2B gains a kind (selfie or card); a selfie belongs to a meeting, a
card picture to a person.
