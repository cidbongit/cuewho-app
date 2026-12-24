# Patch 2B.1: the contact as a card, and merge on a possible duplicate

24 December 2026. Site only: no database or service change. Asked for by Felix after the live test of patch 2A.1.
He chose the card look ("option B", 14:32) from two drawn options and was asked in the same message whether to build
the patch as described; "option B" is taken as that go-ahead.

## Approaches considered

- **A, light card.** White card, violet edge, each detail on its own line. Room for long names and addresses.
  Recommended by the builder.
- **B, printed card.** Violet card in the shape of a business card, white type. Chosen by Felix.
- For the list: full cards for every person were set aside (too much scrolling); compact cards were shown and kept.

## What is built

1. **Contact page.** The header becomes the printed card: monogram, name, role, organisation, then phone, email,
   website and address, each on its own line. The card keeps a business card's proportions and grows taller when the
   details need it. The edit button sits on the card. Status, how you know them, last exchange
   and where they came from sit in one row of chips beneath.
   Added by Felix at 14:34: the website and the address each have their own line with an icon; a long address is
   shortened to two lines, and tapping it opens the whole address in place with "Open in maps".
   Added by Felix at 14:47, 14:57 and 14:58: the card should not look extended at first glance. Every line (name,
   role, organisation, phone, email, website, address) keeps to one line; one that is longer is cut to the line with
   an arrow at its end (first built as a plus; Felix chose the arrow at 15:29); the arrow opens that line and,
   turned up, closes it. What fits carries no arrow.
2. **Live lines.** The phone opens the dialler, the email opens mail, the website opens in a new tab. A website is a
   link only when it is an ordinary web address; anything else is shown as text.
3. **My network list.** Each person is a compact card: monogram, name, role and organisation, and small chips for
   status, how you know them and city. Search, filters and the matching-note line are unchanged.
   Added by Felix at 14:36: the cards alternate down the list through the brand colours, so neighbours never look
   the same; at 15:40 he asked for the pastel versions (violet, green, coral, indigo, ink, each with a strip of the
   full colour down its edge). The colour goes by position in the list, not by person.
4. **Possible duplicate.** Each match has a main button "Merge into <name>". "Keep both" stays, as the second choice.
5. **Merge screen.** Details the saved person lacks are filled from the card (ticked, can be unticked). Where the saved
   value and the card differ, the member chooses "Keep saved" or "Use the card's" for each, the name included; saved
   is the default. The meeting, selfie, follow-up and card picture in the draft go onto the saved person, as before.

## Not in this patch

- A member choosing the colour of their contact cards from the brand colours (asked by Felix at 14:36; decided at
  15:40: one colour for all of a member's cards, and My network keeps alternating). The choice has
  to be kept somewhere, and CueWho keeps nothing in the browser, so it needs the database and the service. It goes
  with the next release.
- Merging two people who are both already saved (needs the service).
- Several phone numbers and emails for one person. Until then, a merge keeps one number and one email.
- WhatsApp marks and links.
- The "2 Million" card's poor reading: waiting for the photo.
