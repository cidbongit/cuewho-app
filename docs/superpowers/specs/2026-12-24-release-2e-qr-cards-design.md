# Release 2E: QR cards

24 December 2026. Approved by Felix on 24 December at 18:17 ("approved"), as written.

Felix asked on 24 December: some people now carry a QR code as their card, with all their details in it. Can CueWho
capture that? And can a CueWho member have their own card as a QR code, or share their details some other way?

## What it is for

Typing a card in is slow and reading print is imperfect. A QR card already holds the details exactly, so reading it
should be the surest way to add someone. And a member who has just met someone needs a quick way to hand over their
own details, without a paper card.

## Goals

1. Read a QR card from a photo, on the phone, into the same draft the member already reviews.
2. Give each member their own card, shown as a QR code that any phone camera can read.
3. Let a member send that card as a contact file through WhatsApp, email or whatever their phone offers.

## Not in this release

- A public web page or link for a member's card. See "Approaches".
- A live scanner that reads as the camera moves. The photo step CueWho already has is used.
- Tapping phones together (NFC), and printed cards.
- Checking that a number in a code really is that person's.

## Would make it a failure

- Anything from a code being saved before the member has seen it.
- CueWho opening or fetching a link found in a code.
- A member's card being visible to anyone they did not show or send it to.
- A code so dense that an ordinary phone struggles to read it.

## What I found

- A QR "card" is one of two things. Some hold the contact itself (a standard contact card: name, organisation,
  role, numbers, emails, website, address). Many card apps instead hold only a link to a web page.
- Android phones (Chrome, Samsung Internet) can read a QR code from a picture by themselves. iPhones cannot yet
  from a web page: the feature is switched off in Safari. So CueWho needs its own small reader as well.
- One small, well-kept open-source library both reads and makes QR codes, with nothing else attached to it. It
  would be part of the site, like the card reader, and fetched only when needed.
- CueWho stores nothing about the member's own contact details today, only their name. Their card needs a place.

## Approaches

**Reading a code**
- A. In the scan screen CueWho already has: the photo is checked for a QR code first, on the phone. **Chosen.**
- B. A separate live scanner. Feels quicker, but it is a second camera path to build and keep working on every
  phone. Can come later if the photo step proves slow.
- C. Send the picture to a reading service. Rejected: card pictures do not leave the phone.

**Which reader**
- A. The phone's own where it has one, CueWho's built-in reader everywhere else. **Chosen.** The phone's own is
  better with a small or tilted code; the built-in one covers iPhones and is the one the tests can run.
- B. The built-in reader only. One path, but weaker on real photos.

**Where a member's own card is kept**
- A. With the account, so it is there on any device. **Chosen.** Needs the database and the service.
- B. On the phone only. Rejected: CueWho keeps nothing in the browser, and the card would not follow the member.

**How a member shares it**
- A. The QR code on their screen, and a contact file through the phone's share sheet. **Chosen.** Nothing is
  published anywhere.
- B. A public page with a link. This would put a member's details on the open web. It needs its own decision, its
  own notice and a way to deal with misuse. Not now.

## The design

### 1. Reading a QR card

- The scan screen says "Photograph the card or its QR code". The photo is checked for a code before the print is
  read. Nothing else about the screen changes.
- **A code that holds the contact:** the name, organisation, role, every number (with its kind: mobile, office,
  home) and email, the website and the work address go into the draft. If the card also has print, the code's
  details are used and the print fills what the code lacks.
- **A code that holds a link:** CueWho does not open it. The link goes into Website, and the screen says "This code
  is a link, not a card" with "Open link" for the member to tap and read for themselves. A WhatsApp link that
  carries a number gives the number, marked On WhatsApp.
- **A code that holds a number or an email:** that is taken.
- **Anything else** (Wi-Fi, a payment code, plain text): "This code is not a contact card." Nothing is taken.
- **Never taken from a code:** a photo, a birthday, a note, a home address. A code can carry these, and they are
  not CueWho's to save unseen.
- Everything lands in the draft as it does today. The member checks it and saves. The same rules about sensitive
  details apply. The picture is kept only if "Keep a picture of this card" is ticked, as now.

### 2. Your own card

- Settings gains "My card": name, role, organisation, up to two phone numbers, email, website, city. Each line has
  a switch for whether it goes on the card.
- **Show my card** fills the screen with the QR code on white, the member's name beneath. Any phone camera reads it
  and offers to save the contact. A CueWho member reads it with card scan.
- **Share** opens the phone's share sheet with a contact file. Where a phone has no share sheet: "Download contact
  file" and "Copy details".
- The code is made on the phone. It is kept short so it reads easily; if the details are too long, the screen says
  which line to shorten.
- The card is the member's own, kept with their account, seen by no one until they show or send it.

### The privacy notice

Reading a code needs no change: the notice already says a card is read on the device. The member's own card does:
CueWho would now keep the member's own contact details, and the notice must say so, and say that showing or sharing
the card hands those details to whoever receives it. That is a new notice version, accepted again.

## How it would be delivered

- **2E.1: reading a QR card.** The site only. One upload, no database change, no service change.
- **2E.2: your own card.** Database, service and site, with the new notice.

Each with its own test record and your yes before anything goes live.

## Decisions I have made that Felix may want to change

1. Where a card has both a code and print, the code wins and the print fills the gaps.
2. CueWho never opens a link from a code. The member can.
3. A photo, a birthday, a note and a home address in a code are ignored.
4. The member's card has at most two numbers and one email, to keep the code easy to read.
5. No public page or link for a member's card.
6. Reading first, as a site-only patch, then the member's card.
7. No "made with CueWho" line inside the contact a member shares.

## Left to the builder

How the photo is searched for a small code, the wording of messages, the look of "Show my card", and the names of
the new fields.

## Amendment 1: more than one card (24 December 2026, 19:35)

Felix, on saying "go" for 2E.2: some people hand out more than one card because they run more than one business,
and so does the member. He asked how CueWho captures such people, and for the member's own cards to show as a pack
like the logo, three visible and the rest behind, popping up like a carousel to shuffle through. Approved 19:40.

### A. My cards (replaces "Your own card" above where they differ)

- A member keeps up to six cards, one for each business or role. Each card has a short label (the organisation
  unless changed), name, role, organisation, up to two phone numbers, email, website and city, each line with its
  switch. The name can differ from card to card.
- **My cards** opens from a button in the top bar, one tap from any screen, and from Settings. It pops up as a
  carousel: the front card in full, two more behind it as in the logo, any others tucked behind the pack.
- Swipe, or tap a card behind, to bring the next one forward. Buttons and arrow keys do the same for anyone who
  cannot swipe. Dots show which card of how many.
- The front card has **Show QR code**, **Share** and "Edit this card". "Add a card" sits at the end of the pack.
  With one card there is no pack, only the card.
- **Show QR code** fills the screen with that card's code on white, with the name, role and organisation beneath
  so the member can see which card is showing. Swiping moves to the next card's code.
- Each card has its own colour from the brand list, so the member can tell them apart at a glance. The main card
  opens first; "Make this my main card" changes which.
- The cards are kept with the account in a table of their own, seen by no one until shown or sent. The notice
  change in "The privacy notice" above stands.

### B. A contact with more than one card

Today a contact holds one role and one organisation. A second card from the same person forces a choice: overwrite
the first business or save the person twice.

- A contact can hold up to six cards. Each has a role, organisation, website and work address, the numbers and
  emails that belong to it, and its own kept picture where the member ticks to keep one. One card is the main one.
- When a scanned card, printed or QR, matches someone already saved, "Possible duplicate" gains a third choice,
  listed first: "Add as another card for" that person. Merging and keeping both stay.
- The contact's page shows their cards in the same carousel. In My network the contact's card shows the main card
  and "2 cards" with the arrow.
- Search and Discover read every card, so a contact is found through any of their businesses.
- Merging two saved contacts whose organisations differ can keep both as two cards of one person. Undo restores
  the two contacts as they were.
- Export includes every card.

### Delivery, replacing the list above from 2E.2 on

- **2E.2: My cards.** Database, service and site, with the new notice.
- **2E.3: a contact with more than one card.** Database, service and site. No notice change expected: these are
  the same kinds of details the notice already covers. Confirmed when it is built.
- Then release 2C.

### Decisions I have made that Felix may want to change

8. Six cards at most, for the member and for a contact.
9. Each of the member's cards has its own colour. The one colour the member picked for contact cards is unchanged.
10. "My cards" gets a button in the top bar, so a card can be presented in one tap.
11. A phone number or email can sit on more than one card.
12. A contact's first card stays the main one until the member changes it.
13. Decision 5 stands: no public page or link for any card.

## Amendment 2: a receiver who has CueWho (24 December 2026, 20:14)

Felix: "if the receiver has CueWho, the scan should immediately connect to his/her CueWho app", "with an option to
also save to his phone's address book". Awaiting approval.

### What is true today

A member who scans a card's code from inside CueWho gets the details in a draft to confirm, but must take a photo
first. A phone camera outside CueWho reads the same code and offers to save the contact to the phone; it knows
nothing of CueWho.

### Approaches

1. **Keep the code as a contact; make scanning inside CueWho immediate.** Works with no internet, and anyone without
   CueWho still gets their phone's own "Add contact". The receiver opens CueWho first. Chosen.
2. **Put a link in the code, so any camera opens CueWho.** Needs internet at the moment of scanning; a person without
   CueWho lands on a web page; the link would point at test.cuewho.com and break when the site moves; and it is the
   public page that decision 5 rules out. Not chosen.
3. **Both, with a switch on each card.** Two kinds of code to explain and test for a gain only members see. Not now.

### The design

- **Scan a QR code.** Quick capture gains an entry beside "Scan business card". It opens the camera inside CueWho and
  looks for a code in what the camera sees, on the phone. When it finds a contact, the review draft opens at once,
  with no photo taken and nothing kept from the camera. A link, a number or an email is handled as release 2E.1
  handles it. "Take a photo instead" stays for a phone that will not show the camera in the page.
- **Nothing is saved until the member confirms**, as with every capture. "Immediately" means the draft is in front of
  them without a photo, not that a contact is added unseen.
- **Also save to my phone's contacts.** On the receipt after saving, and on a contact's page. It hands the phone a
  contact file of that person's name, role, organisation, numbers, emails, website and work address, and the phone
  asks whether to save it. No notes, no photo. A web app cannot write to the address book itself.
- **The notice.** The camera view needs no change: the notice already says a card is read on the device. Handing a
  contact's details to the phone's contacts does: the phone may copy them to Google or Apple, and the notice must
  say so. That is a new notice version.

### Delivery

- **2E.2 patch 1: Scan a QR code.** The site only.
- **"Also save to my phone's contacts"** goes with release 2E.3, which already changes the service, so the founders
  accept one new notice and not two.

### Decisions I have made that Felix may want to change

14. No link in the code; the code stays a contact that works with no internet.
15. A scan opens the draft; it never saves by itself.
16. Two CueWho members are not linked to each other by a scan. Each keeps their own record of the other, seen by
    them alone.
17. The contact file handed to the phone carries no notes and no photo.
