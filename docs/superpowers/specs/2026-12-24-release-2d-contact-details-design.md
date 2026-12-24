# Release 2D: contact details

24 December 2026. Approved by Felix on 24 December at 15:58 ("approved"), as written.

Four things Felix asked for on 24 December while testing patch 2A.1 and release 2B. All four need the database and the
service, which is why they were kept out of the site-only patch 2B.1.

## What it is for

A real card carries more than one number and more than one email, and today CueWho makes the member choose one and
loses the rest. The same person gets saved twice and cannot be put back together. Every contact card looks the same,
and shows initials where people expect a face. This release fixes those four.

## Goals

1. Keep every number and email on a card, and say which is the main one and which is on WhatsApp.
2. Put two saved contacts together into one without losing anything.
3. Let the member choose one colour for all their contact cards.
4. Let the member give a contact a photo.

## Not in this release

- Taking a photo from WhatsApp or any other service. CueWho does not fetch pictures of people.
- A different colour for each contact. Felix decided on one colour for all cards (24 December, 15:40).
- Checking whether a number really is on WhatsApp. The mark is the member's own.
- Bringing a contact's photo in from the phone's contacts. That belongs to the phone picker in release 2C.
- Reading QR-code cards and a member's own QR card (next after this), and a better card reader for hard photos.

## Would make it a failure

- A merge that drops a note, a meeting, a follow-up, a route or a photo.
- A second number that is saved but then cannot be found by search or by the duplicate check.
- A contact photo kept without the member confirming the person agreed.
- A photo of someone being recognised, matched or guessed at by CueWho.

## Approaches considered

**Numbers and emails**
- A. One new table of "contact points" per person, with the main number and email also kept where they are today.
  Everything that reads the main number now (search, duplicates, exports, older screens) keeps working. **Chosen.**
- B. Extra columns on the person ("phone 2", "phone 3"). Simple, but fixed at a small number and awkward for marks.
- C. A list stored as one text field. Cannot be searched or checked properly by the database.

**Merging two saved contacts**
- A. The service does the whole merge as one step that either completes or changes nothing, and gives a receipt.
  **Chosen.** The member sees exactly what will happen first.
- B. The screens move the pieces one request at a time. A lost connection half-way would leave two half-contacts.

**Contact photo**
- A. The member adds it: take or choose a photo, or frame a square from a meeting selfie they already saved. It
  goes through the same upload checks as the selfie. **Chosen.**
- B. CueWho finds the face in a selfie and crops it. Rejected: the notice promises CueWho never recognises anyone.
- C. Fetch a display photo from WhatsApp. Not possible, and not right.

## The design

### 1. Several numbers and emails

- A person can have up to six phone numbers and four emails.
- Each number has a kind (Mobile, Office, Home, Other) and can be marked **On WhatsApp**. One number is the **main**
  one. One email is the main one.
- **Scanning a card:** every number and email found is listed, all ticked. The member unticks what they do not
  want, picks the main one, and marks WhatsApp. "Choose a phone number" goes away.
- **Editing a person:** the same list, with "Add a number" and "Add an email".
- **Contact card:** shows the main number and the main email. If there are more, a small count at the end of the
  line ("2 more") opens the rest. Each number can be tapped to call. A number marked On WhatsApp also has
  "WhatsApp", which opens a chat with that number in WhatsApp. The number goes to WhatsApp only when the member
  taps it.
- **Possible duplicate and merge:** every number and email is checked, not only the main one. Where the saved
  number and the card's number differ, there is a third choice, "Keep both".
- **Search** finds a person by any of their numbers or emails.
- **Exports:** the spreadsheet gains "Other phones", "Other emails" and "WhatsApp" columns.
- People already saved keep their number and email as the main ones. Nothing has to be re-entered.

### 2. Merging two saved contacts

- On a contact's page: "Merge with another contact". The member picks the other person, then which one to keep.
- One screen shows what will happen: details chosen field by field as in the patch (with "Keep both" for numbers
  and emails); and a count of what moves across: notes, meetings and their selfies, follow-ups, routes, card
  pictures.
- Confirming does it in one step. The kept contact has everything; the other is gone. The member gets a receipt.
  **It cannot be undone**, and the screen says so before the button.
- Shortlists that named the contact that went are marked out of date, as they are after a deletion.
- If both have a card picture for the same side, the kept contact's picture stays and the other is listed on the
  screen as "will be removed" before the member confirms.
- My network shows a quiet line when it sees likely duplicates ("2 possible duplicates"), leading to the same merge.

### 3. One colour for all contact cards

- Settings gains "Contact card colour": violet (today's), indigo, ink, green, coral.
- The choice applies to every contact card the member opens. My network keeps its alternating pastel colours.
- The choice is saved with the account, so it follows the member to any device.

### 4. Contact photo

- On a contact's card, the initials can be replaced by a photo. "Add photo" offers: take a photo, choose a photo,
  or use a meeting selfie. For a selfie, the member drags a square over the part to use. CueWho does not find faces.
- Saved only with a tick: "This person is an adult and agreed to me keeping their photo."
- One photo a person. Small: 480 pixels and 60 KB at most. It shows on the card and in My network, and can be
  removed on its own with a receipt.
- It is a photo like the others: off unless photos are switched on for the account, never used to recognise or
  match anyone, never in an export, visible to the member alone.
- **Upload safety:** this is a new upload point. All eleven checks apply as for the selfie, the same limit of 10
  photos an hour and 40 a day covers it, and the release will come with an upload safety report.

### The privacy notice

The notice changes again (version `founder-test-2027-02`): it must say that a member can keep a photo of a contact,
that several numbers can be kept with a WhatsApp mark, and that tapping "WhatsApp" or "Open in maps" hands that
number or address to WhatsApp or Google. Both founders will be asked to accept it at their next sign-in.

## How it would be delivered

Two steps, each with its own test record, and each needing the three approvals as before (database, service, site):

- **2D.1:** several numbers and emails with the WhatsApp mark, and the card colour.
- **2D.2:** the contact photo and merging two saved contacts, with the new notice and the upload safety report.

## Decisions I have made that Felix may want to change

1. Up to six numbers and four emails a person.
2. Number kinds: Mobile, Office, Home, Other. WhatsApp is a separate mark, so an office line can be on WhatsApp too.
3. Card colours offered at full strength (violet, indigo, ink, green, coral), not pastel. Coral carries dark text.
4. The contact photo needs its own consent tick every time, like the selfie.
5. A merge is permanent, with a receipt, and no "undo".
6. The notice is accepted again in 2D.2, not 2D.1, because the photo is what changes what CueWho holds about a person.

## Left to the builder

Table and column names, the wording of error messages, how the count on the card is drawn, and how the list fetches
photos only for the people on screen.

## Amendment 1 (Felix, 24 December, 16:04): a merge can be undone

"We should be able to undo a merge in case one was done in error." This replaces "it cannot be undone" in section 2
and decision 5.

- After a merge the receipt screen offers **Undo**, and for 30 days the kept contact's page shows "Merged with
  <name> on <date> · Undo".
- Undo puts the other contact back as it was: its own details, and everything that came across from it (notes,
  meetings and their selfies, follow-ups, routes, card pictures, numbers and emails). The kept contact goes back to
  the details it had before the merge.
- Anything added to the kept contact after the merge stays with the kept contact.
- To make this possible CueWho keeps, for those 30 days, a record of the merge: the two contacts' details as they
  were and which items moved. The record is the member's own, is deleted after 30 days or when either contact or
  the account is deleted, and is part of what the notice describes.
- After 30 days the merge is permanent.

The 30 days is the builder's call and can be changed.
