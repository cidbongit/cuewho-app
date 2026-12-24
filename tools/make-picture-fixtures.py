# Makes the picture files the upload tests use, as base64 text in test/fixtures/pictures.ts.
# Every picture is drawn here (a colour gradient); none is a photograph of anyone. Run: python3 tools/make-picture-fixtures.py
import base64, io
from PIL import Image
def gradient(w, h, mode='RGB'):
    im = Image.new('RGB', (w, h))
    px = im.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = (x * 255 // w, y * 255 // h, (x + y) * 255 // (w + h))
    return im.convert(mode)
def jpeg(im, **kw):
    b = io.BytesIO(); im.save(b, 'JPEG', quality=kw.pop('quality', 60), **kw); return b.getvalue()
base = jpeg(gradient(320, 240))
exif = Image.Exif(); exif[270] = 'EXIFMARKER taken at home'; exif[271] = 'CameraMaker'
gps = exif.get_ifd(0x8825); gps[1] = 'N'; gps[2] = (6.0, 27.0, 11.0); gps[3] = 'E'; gps[4] = (3.0, 23.0, 45.0)
dressed = jpeg(gradient(320, 240), exif=exif, comment=b'COMMENTMARKER private words', icc_profile=b'ICCMARKER' * 40, xmp=b'<x:xmpmeta>XMPMARKER</x:xmpmeta>')
def patch(data, find, put):
    i = data.index(find); assert i > 0; return data[:i] + put + data[i + len(find):]
sof = base.index(b'\xff\xc0')
soflen = int.from_bytes(base[sof + 2:sof + 4], 'big') + 2
pictures = {
  'baseline': base,
  'progressive': jpeg(gradient(320, 240), progressive=True),
  'grey': jpeg(gradient(320, 240, 'L')),
  'dressed': dressed,                                   # Exif with a location, XMP, a colour profile and a comment
  'trailing': base + b'<script>alert(1)</script>PK\x03\x04TRAILMARKER',
  'selfieBig': jpeg(gradient(1280, 960), quality=40),
  'tooWide': jpeg(gradient(1400, 300), quality=30),
  'tooSmall': jpeg(gradient(150, 150)),
  'card': jpeg(gradient(800, 480), quality=40),
  'cardTooBig': jpeg(gradient(900, 500), quality=30),
  'cmyk': jpeg(gradient(320, 240, 'CMYK')),
  'cutShort': base[:len(base) // 2],
  'noEnd': base[:-2],
  'arithmetic': base[:sof] + b'\xff\xc9' + base[sof + 2:],
  'twelveBit': base[:sof + 4] + b'\x0c' + base[sof + 5:],
  'twoFrames': base[:sof] + base[sof:sof + soflen] + base[sof:],
  'lineCount': base[:sof] + b'\xff\xdc\x00\x04\x00\xf0' + base[sof:],   # a segment that redefines the height after the header
  'png': (lambda b: (gradient(64, 64).save(b, 'PNG'), b.getvalue())[1])(io.BytesIO()),
  'gif': (lambda b: (gradient(64, 64).convert('P').save(b, 'GIF'), b.getvalue())[1])(io.BytesIO()),
  'svg': b'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><script>alert(1)</script></svg>',
  'html': b'<!doctype html><html><body><script>alert(1)</script></body></html>',
  'jpegStartThenHtml': b'\xff\xd8\xff<html><script>alert(1)</script></html>',
}
# a selfie-sized file over the 300 KB limit: a noisy picture at high quality
import random
random.seed(7); noisy = Image.new('RGB', (700, 520)); noisy.putdata([(random.randrange(256), random.randrange(256), random.randrange(256)) for _ in range(364_000)])
pictures['tooHeavy'] = jpeg(noisy, quality=90)
# contact photos (release 2D.2): square, 120 to 480 pixels, 60 KB at most
pictures['face'] = jpeg(gradient(320, 320))
pictures['faceDressed'] = jpeg(gradient(320, 320), exif=exif, comment=b'COMMENTMARKER private words', xmp=b'<x:xmpmeta>XMPMARKER</x:xmpmeta>')
pictures['faceBig'] = jpeg(gradient(600, 600), quality=30)
pictures['faceHeavy'] = jpeg(noisy.crop((0, 0, 480, 480)), quality=30)   # about 65 KB: small enough to be read, too heavy to keep
# Repair 2 (after the Stage 2 review): the picture itself is now read and written out again, so the tests need real
# pictures in each shape a phone or a library makes, and files that only look like one.
def segment(data, marker, nth=0):
    i = 2
    while data[i] == 0xff:
        m, n = data[i + 1], int.from_bytes(data[i + 2:i + 4], 'big')
        if m == marker:
            if nth == 0: return i, i + 2 + n
            nth -= 1
        if m == 0xda: break
        i += 2 + n
    raise ValueError(hex(marker))
SCRIPT = b'<script src=//x.example/a.js></script>'
dqt0, dqt0end = segment(base, 0xdb); sos, scan = segment(base, 0xda)
ownq = [[min(255, 2 + (i * 7) % 23 + i // 3) for i in range(64)], [min(255, 5 + (i * 5) % 31 + i // 2) for i in range(64)]]
pictures.update({
  'full': jpeg(gradient(320, 240), subsampling=0),                      # no colour subsampling (4:4:4)
  'half': jpeg(gradient(320, 240), subsampling=1),                      # colour halved across only (4:2:2)
  'odd': jpeg(gradient(333, 251)),                                      # sides that are not a multiple of 16
  'restarts': jpeg(gradient(320, 240), restart_marker_blocks=7),        # restart markers through the picture data
  'optimised': jpeg(gradient(320, 240), optimize=True),                 # the file's own coding tables
  'ownTables': jpeg(noisy.crop((0, 0, 320, 240)).resize((320, 240)), quality=70, qtables=ownq, optimize=True),   # tables no library ships
  'noisy': jpeg(noisy.crop((0, 0, 320, 240)), quality=80),
  # files that look like a JPEG photo
  'pageInTable': base[:dqt0 + 5] + (b'<html><script>alert(1)</script></html>' + b'A' * 64)[:64] + base[dqt0end:scan] + b'\xff\xd9',   # the review's file: a web page in a table, no picture
  'textInTable': base[:dqt0 + 5] + (SCRIPT + b'A' * 64)[:64] + base[dqt0end:],        # a real picture whose table spells a script tag
  'spareTable': base[:sof] + b'\xff\xdb\x00\x43\x03' + (SCRIPT + b'B' * 64)[:64] + base[sof:],   # an extra table nothing uses
  'halfPicture': base[:scan + (len(base) - 2 - scan) // 2] + b'\xff\xd9',             # the picture data stops half way, then a proper end
  'junkBeforeEnd': base[:-2] + b'<script>alert(1)</script>JUNKMARKER' + b'\xff\xd9',   # words after the last of the picture, before the end
  # the same three, square, so they reach the contact photo checks
  'faceTextInTable': (lambda f: f[:segment(f, 0xdb)[0] + 5] + (SCRIPT + b'A' * 64)[:64] + f[segment(f, 0xdb)[1]:])(pictures['face']),
  'facePageInTable': (lambda f: f[:segment(f, 0xdb)[0] + 5] + (b'<html><script>alert(1)</script></html>' + b'A' * 64)[:64] + f[segment(f, 0xdb)[1]:segment(f, 0xda)[1]] + b'\xff\xd9')(pictures['face']),
  'faceJunkBeforeEnd': pictures['face'][:-2] + b'<script>alert(1)</script>JUNKMARKER' + b'\xff\xd9',
  'hugeClaim': base[:sof + 5] + b'\xff\xff\xff\xff' + base[sof + 9:],               # says it is 65,535 pixels each way
})
with open('test/fixtures/pictures.ts', 'w') as f:
    f.write('// GENERATED by tools/make-picture-fixtures.py. Drawn gradients and deliberately broken files; no photograph of anyone.\n')
    f.write('const b = (s: string) => Uint8Array.from(Buffer.from(s, "base64"))\n')
    for k, v in pictures.items(): f.write(f'export const {k} = b("{base64.b64encode(v).decode()}")\n')
print({k: len(v) for k, v in pictures.items()})
