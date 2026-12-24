# Release 2B: upload safety report

24 December 2026. Release 2B is the first CueWho release that accepts a file. This report goes through every place a
file can come in, against the eleven upload safety checks, and says what was tested and how.

> **Correction, 25 December 2026 (repair 2).** The independent review of Stage 2 showed that checks 1, 4 and 8
> below did not hold for one kind of file: one laid out like a JPEG, with a web page written into a table and no
> picture. The service copied picture parts without reading the picture, so that file was stored. Words placed
> among the picture data were stored too. From repair 2 every photo is decoded and written out afresh, and such
> files are refused. The corrected table and the new bypass attempts are in `repair-2.md`. The text below is left
> as it was written.

## Where a file can come in

| # | Upload point | What it is | Does anything leave the phone? |
|---|---|---|---|
| 1 | Meeting selfie | A photo taken or chosen on "How you met" | Yes, when the member ticks the consent box and saves |
| 2 | Kept card picture | A small copy of a scanned card, front and back | Yes, only when the member ticks "Keep a picture of this card" |
| 3 | Card scan (reading) | The photo the card reader works on | No. Read on the phone and discarded, as in release 2A |

There is no other upload. No document, spreadsheet, archive, audio or video is accepted anywhere.

## The eleven checks

"Server" means the rule is held by the CueWho service or the database, so it holds for someone who bypasses the app
and calls the service directly. Every server rule below was tested that way.

| Check | Selfie | Kept card picture | How it is held |
|---|---|---|---|
| 1. Real file type from the bytes | Pass | Pass | Server. The service ignores any label and reads the file's own structure from its first byte to its end marker. Only a JPEG photo passes. The database also refuses any stored picture that does not start with the JPEG bytes |
| 2. Random names | Pass | Pass | No file name is sent, accepted or stored. Each picture gets a random id made by the service |
| 3. Stored outside the app server | Pass | Pass | Pictures are kept in the database (London), never in the website's folder. Nothing uploaded can be served as part of the site |
| 4. Images re-saved | Pass | Pass | Twice. The page redraws every photo before sending, which drops location and camera details. The server then rebuilds the file from its picture parts only: location (GPS), camera details, colour profiles, comments, thumbnails and anything after the end of the picture are not copied |
| 5. Size limit | Pass | Pass | Server. Selfie: 300 KB and 200 to 1280 pixels a side. Card: 120 KB and 120 to 800 pixels. The database repeats both limits. A request larger than its route allows is dropped while it is still arriving |
| 6. Every check on the server | Pass | Pass | Every rule in this table that says "Server" was tested by calling the service directly, without the app |
| 7. Private | Pass | Pass | Stricter than expiring links: there are no links. A picture has no web address. It is returned only inside a signed-in answer to its owner. Another member asking for it gets the same "not found" as for a picture that does not exist |
| 8. No SVG or HTML as images | Pass | Pass | Server. PNG, GIF, SVG and HTML are refused, including when labelled as JPEG. So is a file that starts like a JPEG and continues as a web page |
| 9. Virus scan of documents | Not applicable | Not applicable | No documents are accepted. The only accepted file is a JPEG photo, and it is rebuilt, not stored as sent |
| 10. Deletion date | Decided otherwise | Decided otherwise | The approved design keeps a photo until the member removes it. It goes when the member removes it, when its meeting or person is deleted, and when the account is deleted. There is no automatic date. See "Still open" |
| 11. Upload rate per account | Pass | Pass | Server. 10 photos an hour and 40 a day for each account, selfies and card pictures counted together. A repeated request counts once |

Two more rules sit on top of the eleven:

- **Switched on per account.** Photos are off for every account unless switched on. The migration switches them on
  for the accounts that exist when it is applied, which are the two founders'; any account made later starts with
  photos off. With photos off, the service refuses every photo (code E18) and the screens
  offer none.
- **Consent each time.** The service stores a selfie only when the request itself says everyone in it agreed, and a
  card picture only when the request says "keep". A photo is refused (code E19) until the member has accepted the
  notice that covers photos.

## Bypass attempts, by direct call to the service

All refused, and nothing stored, unless the line says otherwise.

| Attempt | Result |
|---|---|
| PNG, GIF, SVG, HTML page, each sent as the "jpeg" | Refused |
| A file that starts with the JPEG bytes and continues as a web page | Refused |
| A JPEG cut short; one with no end marker; one with two pictures in it; CMYK; 12-bit; arithmetic-coded; one that changes its own height part-way | Refused |
| A real JPEG with a script added after its end | Accepted as the picture it is. The script is not stored |
| A JPEG carrying GPS location, camera maker, a colour profile, XMP data and a comment | Accepted. None of the five is in the stored file. The pixels are identical to the original |
| A selfie of 330 KB; one 1400 pixels wide; one 150 pixels square | Refused |
| A card picture 900 pixels wide | Refused |
| A request of 600,000 characters to a photo route; 20,000 to an ordinary route | Refused before being read |
| A request that claims to be 99 MB; one that never ends | Refused. The first without reading any of it, the second as soon as it passes the limit |
| No consent; consent as text "true"; consent as the number 1 | Refused |
| "Keep" missing or false on a card picture; side 0, 3 or "1" | Refused |
| A second selfie on a meeting that has one; a second picture for the same side of a card | Refused |
| Member B fetching, attaching to, or deleting member A's photo | Refused, with the same answer as for a photo that does not exist. No bytes returned |
| An account with photos switched off | Refused (E18). Everything else on the account still works |
| An account on the earlier notice | Refused (E19) until the new notice is accepted. Everything else still works |
| An 11th photo in an hour | Refused (E17). A meeting without a photo still saves. An hour later photos save again. Another member is unaffected |
| The same upload sent twice | One photo stored, counted once |
| A selfie on a history line that is not a meeting | Refused |

A real photo was also run through the rebuild step: the card photo Felix sent on 24 December (a WhatsApp-compressed
JPEG). It came out with identical pixels. That photo is not in the repository.

## What changed in this release because of the checks

- The service gained a per-route size limit. Before, every request was limited to 16 KB; that stays for every route
  except the three that carry a photo.
- **Found and fixed:** the service used to read a whole request and measure it afterwards. At 16 KB a save that
  mattered little. It now stops reading as soon as a request passes its limit, and refuses one that declares a
  larger size without reading it.
- The database refuses any photo row that is over size, over or under the pixel limits, not a JPEG by its first
  bytes, or whose recorded size differs from its real size. This is a second lock behind the service's own checks.
- Photos are never part of an export. The export says how many are held.
- Pictures the page has fetched are held in memory for the sitting only and dropped at sign-out. Nothing is written
  to browser storage.

## Still open

1. **No automatic deletion date (check 10).** This follows the approved design. If you want one, the simplest rule is
   "a selfie is deleted N months after the meeting unless you keep it". Not built.
2. **The picture data itself is copied, not redrawn, on the server.** The server drops everything that is not
   picture data and checks the structure, but it does not decode and re-encode the pixels: the platform the service
   runs on does not allow image libraries. The page does redraw every photo before sending. A specially built file
   sent by bypassing the app could therefore carry odd data inside its picture stream. It would be stored as a
   JPEG, returned only to the account that uploaded it, and shown only as an image.
3. **A kept card picture is not checked for what is on it.** It can show anything printed or written on the card.
   The screen and the notice say so, and the tick is off by default.
4. **Whether the hosted service is comfortable with a 400 KB request** can only be confirmed on the live service.
   Supabase publishes no request size limit for functions, and the limits it does publish (256 MB of memory, two
   seconds of processing) are far above what a photo needs. The first live selfie will confirm it.
5. **Not independently reviewed.** This report and the tests were written by the same author as the code.
