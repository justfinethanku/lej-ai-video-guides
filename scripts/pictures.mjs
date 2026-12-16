// What a picture has to be before ffmpeg or the drawing browser is given it.
//
// A browser that has been taken over chooses every byte it sends back: the filming browser's frames, its screenshots and the
// logo it reads off a customer's page. ffmpeg works out for itself what a file is, and reads dozens of formats, so a hostile
// page could hand it any of them. These checks say what is allowed before a picture is written, and the arguments at the end tell
// ffmpeg to read nothing else (frameInput, at the end).
//
// One copy of this file is patchreel-site's scripts/video/pictures.mjs and one is the guide kit's scripts/pictures.mjs, where
// the filming program uses it. The two must stay the same text (patchreel-site's tests/unit/pictures.test.mjs checks that).

export class NotAPicture extends Error {}
// A picture that is what it says but larger than this program will draw. A caller that can do without it (a logo, which is
// drawn four times its size when read) skips it; any other NotAPicture means the browser sent something else.
export class PictureTooBig extends NotAPicture {}

const MAX_BYTES = 24 * 1024 * 1024;
// Far above any page picture this program takes (a film frame is under 5 million pixels, a phone picture about 3 million),
// and far below what could take gigabytes to decode.
const MAX_PIXELS = 36_000_000;

const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_END = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

function reject(what, why, kind = NotAPicture) {
  throw new kind(`${what} is not a usable picture (${why}).`);
}

function sized(what, width, height) {
  if (!(width > 0 && height > 0)) reject(what, "it has no size");
  if (width * height > MAX_PIXELS) reject(what, `it is ${width} by ${height} pixels, which is too many`, PictureTooBig);
  return { width, height };
}

// A JPEG as Chromium makes it: the start marker, then headers in order up to the first scan, exactly one frame header
// among them (baseline or progressive Huffman), and the end marker last. Returns its size. The picture data after the first
// scan is not read here; ffmpeg's own decoder does that, and it is held to the mjpeg reader by frameInput below.
export function checkJpeg(bytes, what = "A frame") {
  if (!Buffer.isBuffer(bytes)) reject(what, "it is not bytes");
  if (bytes.length < 125) reject(what, `it is ${bytes.length} bytes long`);
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) reject(what, "it does not start as a JPEG does");
  if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) reject(what, "it does not end as a JPEG does");
  // Only a picture that is what it says can be too large; anything else is refused as not a picture.
  if (bytes.length > MAX_BYTES) reject(what, `it is ${bytes.length} bytes long`, PictureTooBig);
  let size = null;
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) reject(what, "its headers are not in order");
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    if (marker === 0xd8 || marker === 0xd9) reject(what, "it has a second start or an early end");
    const length = bytes.readUInt16BE(at + 2);
    if (length < 2 || at + 2 + length > bytes.length) reject(what, "one of its headers runs past its end");
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (size) reject(what, "it has two frame headers");
      if (length < 8) reject(what, "its frame header is too short");
      size = sized(what, bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5));
    } else if (marker >= 0xc3 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      reject(what, "it is a kind of JPEG this program does not read");
    } else if (marker === 0xda) {
      return size ?? reject(what, "its picture data comes before its frame header");
    }
    at += 2 + length;
  }
  return reject(what, "it has no picture data");
}

// A PNG: its signature, a header chunk that comes first, and its end chunk last. Returns its size.
export function checkPng(bytes, what = "A picture") {
  if (!Buffer.isBuffer(bytes)) reject(what, "it is not bytes");
  if (bytes.length < 57) reject(what, `it is ${bytes.length} bytes long`);
  if (!bytes.subarray(0, 8).equals(PNG_START)) reject(what, "it does not start as a PNG does");
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString("latin1", 12, 16) !== "IHDR") reject(what, "its header chunk is missing");
  if (!bytes.subarray(bytes.length - 12).equals(PNG_END)) reject(what, "it does not end as a PNG does");
  if (bytes.length > MAX_BYTES) reject(what, `it is ${bytes.length} bytes long`, PictureTooBig);
  return sized(what, bytes.readUInt32BE(16), bytes.readUInt32BE(20));
}

// The shape of a logo that is a PNG or a JPEG, or null when it is neither (a drawing, say) or is too large to draw. Only for
// laying a logo out, so a JPEG with bytes after its end marker (uploads often have them) is measured up to that marker.
export function pictureSize(bytes) {
  const end = bytes.lastIndexOf(Buffer.from([0xff, 0xd9]));
  for (const check of [(b) => checkPng(b), (b) => checkJpeg(end > 0 ? bytes.subarray(0, end + 2) : b)]) {
    try {
      return check(bytes);
    } catch (error) {
      if (!(error instanceof NotAPicture)) throw error;
    }
  }
  return null;
}

// How ffmpeg is told to read the frames in a list file (a concat list of .jpg files): nothing but that list and JPEG files,
// no protocol but a file, and an error stops it instead of dropping the frame (without -xerror it exits 0 and the picture
// quietly loses frames). Format and codec are named, not left to ffmpeg to work out from each file's content.
export const frameInput = (listFile) => [
  "-xerror",
  "-protocol_whitelist", "file",
  "-format_whitelist", "concat,image2,jpeg_pipe",
  "-codec_whitelist", "mjpeg",
  "-f", "concat", "-safe", "0",
  "-c:v", "mjpeg",
  "-i", listFile,
];
