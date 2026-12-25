# Release 2C: people you bring in

25 December 2026. Approved by Felix on 25 December at 04:04 ("approved the 2C design"), as written, with the two
features on for every signed-in member ("On for everyone"). Follows `2026-12-23-stage-2-design.md`, which Felix approved on 23 December and
which already settles what 2C is: the phone contact picker, the connections file, the access tests for all of
Stage 2, the upload safety report and the independent review. This document says how the two features are built
and what has changed since.

## What it is for

Everyone in a member's network so far was typed, dictated, pasted, or read from a card or a code. Most of the
people a member already knows are somewhere else: in their phone, and in their LinkedIn connections. 2C lets a
member bring one of them in, review the draft, and save, without CueWho ever holding the address book or the file.

## What 2C still has to do

| Part of 2C, as approved | State |
|---|---|
| Independent review of Stage 2 | Done on 24 December; five repairs followed, all live. Its file is in the repository with the status of each finding |
| Access tests for all of Stage 2 | Already in place: the two-account suite fails if any route has no case, and every Stage 2 route has one. 2C adds no route, so nothing is added here; the suite is run and recorded |
| Upload safety report | A check of every place a file enters, one table, at the end of 2C |
| Pick from phone contacts | To build |
| Connections file | To build |

## What a member can do

**Pick from phone contacts.** On Capture, where the phone offers it. The phone's own picker opens and the member
chooses one contact. CueWho receives that one contact's name, numbers and emails, and nothing else from the address
book: no photo, no address, no other contact. They open as the usual "Add person" draft, to correct and save. The
person is recorded as having come from a phone contact.

**Search your connections file.** On Capture, signed in. The member chooses the connections file LinkedIn gave
them. It is read on the phone. The screen says how many people it holds and offers one search box: name, company
or role. The member taps a person, reviews the draft (name, organisation, role, and email where the file has one),
and saves. The list stays open so they can bring in another. A row already saved in this sitting is marked, and so
is a row that looks like someone already in the network. Closing the screen drops the file.

## Goals

1. From the phone's contacts to a saved, reviewed person in three taps and a Save.
2. Find one person in a file of several thousand in a few keystrokes, on a phone.
3. Nothing from the address book or the file reaches the service except the one person the member saved.

## Not in this release

- Bringing in more than one person at a time, from either place.
- Reading, counting or matching the address book. CueWho cannot: the phone hands over only what was picked.
- A contact's photo or home address from the phone. They are never asked for.
- The LinkedIn profile address and the "connected on" date in the file. They are left where they are.
- Excel files, zipped exports, and files from other networks.
- Either feature in practice mode. Practice stays as it is.

## Would make it a failure

- Any part of the file or the address book sent to the service, written to browser storage, or still in memory
  after the screen is closed.
- A person saved without the member having seen and confirmed the draft.
- A row or a phone contact counting as evidence that someone can help with a project.
- Text from a file shown as anything but text.

## Approaches

**Where the picked contact goes**

| Approach | Trade-off | Verdict |
|---|---|---|
| Into the existing "Add person" draft, already filled | One screen the member knows; the duplicate warning, the sensitive-detail check and the numbers editor all apply unchanged | Chosen |
| Its own review screen | Could show what was left out more prominently. A second form to keep in step with the first | Rejected |
| Saved at once, edited afterwards | Fastest. Breaks "only what you confirm is saved" | Rejected |

**How the file is searched**

| Approach | Trade-off | Verdict |
|---|---|---|
| Read the whole file into the page's memory once, search as the member types, show the first 50 matches | Simple and instant up to the 5 MB limit (tens of thousands of rows). The file's text sits in memory while the screen is open | Chosen |
| Read it in pieces as needed | Less memory. Slower and more code, for files that are small anyway | Rejected |
| Send it to the service to search | Would work on any phone. The file must never be sent | Rejected by the Stage 2 design |

**Who gets the two features**

| Approach | Trade-off | Verdict |
|---|---|---|
| Every signed-in member | No database change. Today the only members are the two founders. Before anyone else is invited this has to be decided again | Chosen by Felix, 25 December |
| A switch on each account, off by default, on for the founders, as photos are | Matches how photos are handled, and the validation plan's rule of no address-book imports in live research. Costs a database change (migration 13) and a service change now | Not chosen |

## How it is built

- **No new route and no database change.** A person brought in is saved through the same route as a typed person,
  with where they came from set to "phone" or "file". The service already accepts both values.
- **The picker.** Offered only where the browser has it, checked at the moment Capture opens. It asks for name,
  numbers and emails only. Numbers are put in the international form CueWho uses; up to six numbers and four emails
  go into the draft, and if the contact has more the draft says how many were left out. If the phone refuses to
  open its picker, the screen says so and typing is still there.
- **The file.** A new small module reads the text: it finds the header line (LinkedIn puts a few lines of notes
  above it), reads quoted values properly, and keeps name, company, position and email for each row with a name.
  Searching ignores case and accents. The rows live in one variable that is emptied when the screen closes.
- **The privacy notice changes, so both founders accept it again.** Version `founder-test-2027-05`. The line
  "CueWho does not read your phone's address book or any file of your connections in bulk" is replaced by what is
  now true, in plain words: picking one contact hands CueWho that one contact's name, numbers and emails; a
  connections file you choose is read on your phone to search it and is never sent; only a person you save is kept.
  This is the one service change in 2C.
- **Where the code lives.** The file reading moves out of the screens into its own module so it can be tested line
  by line. The unused practice version of both features is removed.

## Upload safety: the connections file

The file is chosen by the member and never leaves the phone, so the service has nothing to check. It is still a
file coming in, and the checks are applied where they mean something.

| Check | Connections file |
|---|---|
| 1. Real type from the bytes | Read as text. A file holding binary data, or one that starts like a zip, an Excel workbook, a PDF or a picture, is refused whatever its name says |
| 2. Random name | The file's name is not kept, shown or sent |
| 3. Outside the app server | Not stored anywhere |
| 4. Re-save | Not a picture |
| 5. Size limit | 5 MB, checked before reading |
| 6. On the server | Nothing of the file reaches the server. The one person saved goes through the same route and checks as a typed person |
| 7. Private | In the page's memory only, for this member, on this phone |
| 8. No SVG or HTML | Every value is shown as text and nothing else. A row holding markup is tested |
| 9. Virus scan | Not applicable: the file is never stored, opened as a document or passed on |
| 10. Deletion date | Dropped when the screen closes |
| 11. Upload rate | Not applicable to the file. Saves are limited as for any member |

The phone picker hands over text, not a file. The three photo upload points are unchanged.

## How it is tested before you see it

- **The file reader, line by line.** Notes above the header; quotes, commas and line ends inside a value; a
  byte-order mark; Windows line ends; a missing column; a row with no name; a 5 MB file; a binary file and a
  workbook renamed .csv; a row holding markup and a row starting with "=".
- **In a browser, signed in.** The whole path for each feature, with a made-up file and a stand-in picker. For both:
  no request carries anything until Save, and the saved person records where they came from. The picker button is
  absent where the browser has no picker. After the screen closes, nothing of the file is left.
- **Access.** The two-account suite, unchanged, run and recorded.
- **The notice.** Both the old and the new version: a member on the old one is asked to accept before going on.

## What I do not know yet

- **Whether the picker opens on your phones.** Chrome on Android offers it. Samsung Internet says it does, and has
  had a fault where the picker failed to open. iPhones do not offer it; there the button will not appear, and the
  file still works.
- **The column names in a LinkedIn file from an account not set to English.** I have assumed the English names.
  If they differ the screen will say the file is not one it can read, and I will add the names it finds.
- **Whether LinkedIn's file has changed shape.** The reader is written to the shape I know. Your own file is the
  real test; it stays on your phone.

## Calls I made (correct any of them)

- **Signed in only, and not in practice.** Practice mode shows no connections or contacts features today.
- **Only name, company, position and email are taken from the file.** The profile address is a link; CueWho does
  not keep it.
- **A row that looks like someone already saved is marked, not hidden.** Two people can share a name.
- **The file's name is never shown.** It can hold the member's own name and a date; nothing needs it.
- **This design was checked by me reading it as a builder, not by a second reader.**

## The one question, answered

On for every signed-in member, or behind a switch on each account as photos are? Felix chose on for everyone. It is
to be decided again before anyone beyond the founders is invited, because the validation plan rules out
address-book imports in live research.

## What approval covers

Approving this approves the two features as described, the new notice version and the calls above. It does not
approve deploying the service or publishing the site; that is asked for separately, as before.
