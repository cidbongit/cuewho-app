# Test record and upload safety report: repair 2 (the photo check)

25 December 2026. Service only: no database change, no site change, no new notice. The second repair after the
independent review of Stage 2. It covers review item 8.

## What was wrong

The service checked that an upload was laid out like a JPEG photo, then copied the picture parts into a new file. It
never read the picture. The review built a file laid out like a JPEG, with a web page written into one of its
tables and no picture at all, and the service stored it as a contact photo (answer 201). Sent through the route in
a test, the same file was stored here too.

Two smaller holes of the same kind were found while writing the tests:

- Words placed after the last of the picture data, before the end marker, were stored with the picture.
- A file whose picture data stopped half way, followed by a proper end marker, was stored.

No stored photo could ever be opened as a web page: a photo has no address and travels only inside a signed-in
answer to its owner. But upload safety checks 1, 4 and 8 were reported as passing in releases 2B and 2D.2, and for
these files they did not hold. Both reports now carry a correction.

## What is now so

Every photo is read as a picture and written out again. Nothing of the upload is copied.

1. **It must be one ordinary photo.** Baseline JPEG, 8 bits, grey or colour, one frame, one scan. Progressive
   JPEGs are now refused; the app has never sent one (it redraws every photo on the phone first, which gives a
   baseline file).
2. **The picture is decoded.** Block by block, to the numbers that make the picture. The data must fill the whole
   picture and be followed at once by the end marker. A file with no picture, half a picture, or anything between
   the picture and the end, is refused.
3. **It is written out afresh with CueWho's own tables.** The standard quantisation tables at the quality nearest
   the upload's, the standard coding tables, and a header written by the service. The upload's own tables, its
   restart markers, spare tables, Exif, XMP, colour profiles, comments and anything after the end are left behind.
4. **A picture made with the standard tables comes back the same picture, bit for bit.** That is what Chrome and
   Android phones send. Any other picture is re-quantised once to the nearest standard table.
5. **The limit still holds, and rewriting never causes a refusal.** If a picture arrived within its size limit and
   the standard tables alone would take it over, the quality comes down a little until it fits. A picture that
   arrived over the limit is refused as before.

`supabase/functions/_shared/jpeg.ts` is rewritten (247 lines, no outside code). `routes/photos.ts` passes each
kind's limit to it. Nothing else in the service changed.

## Upload safety: the eleven checks, for all three upload points

The selfie, the kept card picture and the contact photo all pass through the same function. "Server" means the
rule holds for someone who bypasses the app.

| Check | Result | What changed in this repair |
|---|---|---|
| 1. Real file type from the bytes | Pass, corrected | Server. Before: the layout was read. Now: the picture itself is decoded, and only a file that holds a whole picture passes |
| 2. Random names | Pass | Unchanged. No file name is sent, accepted or stored |
| 3. Stored outside the app server | Pass | Unchanged. In the database, never in the website's folder |
| 4. Images re-saved | Pass, corrected | Server. Before: picture parts were copied, so anything written inside a table or among the picture data was stored. Now: the picture is decoded and written out afresh; tables and header are the service's own |
| 5. Size limit | Pass | Unchanged limits. The size checked is that of the rewritten file |
| 6. Every check on the server | Pass | Every test below calls the service or the function directly, without the app |
| 7. Private | Pass | Unchanged. No link to a photo exists |
| 8. No SVG or HTML as images | Pass, corrected | Server. PNG, GIF, SVG and HTML were already refused. Now a file laid out like a JPEG with a page inside is refused too |
| 9. Virus scan of documents | Not applicable | No documents are accepted |
| 10. Deletion date | As decided in 2B | Unchanged. Still open, as recorded in the 2B report |
| 11. Upload rate per account | Pass | Unchanged. 10 an hour, 40 a day |

## Bypass attempts

| Attempt | Before | Now |
|---|---|---|
| The review's file: a JPEG layout, a web page in a table, no picture | Stored | Refused, nothing stored |
| A real picture with a script tag written over one of its tables | Stored with the script tag | Stored as a picture; the words are gone |
| A real picture with a spare, unused table holding a script tag | Stored with the script tag | Stored; identical to the plain picture |
| Words after the last of the picture, before the end marker | Stored with the words | Refused |
| Picture data that stops half way, then a proper end marker | Stored | Refused |
| A small file claiming to be 65,535 pixels each way | Stored (then refused for size) | Refused at once |
| A progressive JPEG | Stored | Refused |
| PNG, GIF, SVG, HTML; cut short; no end; CMYK; 12-bit; two frames; arithmetic coding; a late change of height | Refused | Refused |
| A picture with location, camera details, a colour profile, XMP and a comment | Stored without them | Stored without them; identical to the plain picture |
| 4,000 randomly damaged copies of real pictures | Not tried | Each one either refused cleanly or rewritten into a settled file; none broke the reader |

## Checks

| Check | Result |
|---|---|
| Type check | clean |
| Unit, service and database tests | 591 passed, 60 files (was 581). The JPEG tests were rewritten: 15 tests, 9 of them new |
| Browser tests | 169 passed on the final run. Photos here are made by a real browser and go through the new function |
| Smoke run, real entry under Deno on PostgreSQL | 92 of 92 from source and 92 of 92 from the staged bundle (38 files). Two new checks |
| Independent decoder | Each rewritten test picture was opened with the Pillow library and compared with its upload, pixel by pixel. Ten standard-table pictures, the restart-marker picture, the own-coding-tables picture and the Exif picture: identical. A noise picture with tables no library ships: 34.4 dB. The script-in-a-table picture: 56.9 dB |
| Time to rewrite | 330 KB picture: 45 ms. 65 KB: 12 ms |

## Honest notes

1. One browser test, in Discover and nothing to do with photos, failed once in the first full run (a dialog did
   not appear within five seconds). It passed three times out of three when repeated, and the next full run was
   169 of 169. I did not find the cause.
2. Two tests passed the first time they ran: the damaged-copies test, written after the code as a hardening check,
   and the "same picture bit for bit" test, which the old code also satisfied because it copied.
3. Two older selfie tests used a progressive picture only as "a second picture". They now use another one.
4. The independent whole-branch review was a self-review. The pixel comparison with Pillow is the one outside check.

## Still open, known

1. **A picture's own coded data.** A determined person could design a picture whose coded data, once rewritten,
   contains chosen bytes. This is true of any image format after any re-saving. The protection there is unchanged:
   a photo has no address and is never served as a page.
2. **Not checked on an iPhone.** If Safari writes tables that are not the standard ones, its photos are
   re-quantised once (a small loss) and may be brought down in quality to stay within the limit. Chrome and Android
   are unaffected.
3. **Photos already stored on live** were stored by the old copying. They were all made by the app in the founders'
   own browsers. They are not rewritten by this repair.
4. Photos are still not switched on by a database rule, and the service login could still file a photo under a
   merge (two of the review's minor findings). Later repairs.

## Deployment

Approved by Felix at 00:45 on 25 December 2026 ("merge"). One step: the service. No migration and no site upload.

- **Service.** Merged into `main` (`8942316`). Felix ran the deploy-service workflow and reported green at 00:57.
  Version 11 is active, deployed at 00:56:48 Lagos. All 33 deployed files are identical to `main` by sha256,
  the new `jpeg.ts` among them (`111a53c35cc2879a…`). From the test site's origin, without signing in: health
  answers 200; reading people, sending a photo and reading a photo each answer 401 E13.
- **Site.** Unchanged: the 2E.3 build.
- **Not done on live.** No photo was sent with a signed-in account. The new behaviour is proven on the local
  service and under Deno only; live was checked for being the same code.
