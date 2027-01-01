// NOTE: import the CJS build explicitly. Metro resolves pdf-lib's ESM
// build by default, whose tslib default-import interop throws at
// runtime ("Cannot destructure property '__extends' ...") and takes
// the whole app down. The CJS build requires tslib normally.
import {
  PDFDocument,
  StandardFonts,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from 'pdf-lib/cjs/index.js';

/**
 * Turn picked photos/files into a single PDF (pure JS, no RN imports
 * so it can be unit-tested in Node):
 *   - images (JPEG/PNG bytes) → one page each, sized exactly to the
 *     image (full-bleed: the photo fills the whole page corner to
 *     corner, no margins, no white border, nothing cropped)
 *   - existing PDFs           → pages copied in, in pick order
 *   - text files              → wrapped text pages (WinAnsi-safe)
 *
 * Items that fail to convert (corrupt image, encrypted PDF, …) are
 * skipped and reported in `failed`; conversion only throws when NOTHING
 * could be converted.
 */

const PAGE_W = 595.28; // A4 width in points
const PAGE_H = 841.89; // A4 height in points
const MARGIN = 36;
const TEXT_SIZE = 11;
const TEXT_LEADING = 15;

/* ---------------- base64 <-> bytes (RN-safe, chunked) ---------------- */

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = (() => {
  const map = {};
  for (let i = 0; i < B64_CHARS.length; i += 1) map[B64_CHARS[i]] = i;
  return map;
})();

export function base64ToBytes(base64) {
  const clean = String(base64 || '').replace(/\s+/g, '').replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let oi = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_LOOKUP[clean[i]] || 0;
    const b = B64_LOOKUP[clean[i + 1]] || 0;
    const c = clean[i + 2] !== undefined ? B64_LOOKUP[clean[i + 2]] || 0 : 0;
    const d = clean[i + 3] !== undefined ? B64_LOOKUP[clean[i + 3]] || 0 : 0;
    if (oi < out.length) out[oi++] = (a << 2) | (b >> 4);
    if (oi < out.length) out[oi++] = ((b & 15) << 4) | (c >> 2);
    if (oi < out.length) out[oi++] = ((c & 3) << 6) | d;
  }
  return out;
}

export function bytesToBase64(bytes) {
  let out = '';
  const STEP = 3 * 1024 * 1024; // multiple of 3 → padding only at the very end
  for (let start = 0; start < bytes.length; start += STEP) {
    const end = Math.min(start + STEP, bytes.length);
    let s = '';
    for (let i = start; i < end; i += 3) {
      const a = bytes[i];
      const b = i + 1 < end ? bytes[i + 1] : undefined;
      const c = i + 2 < end ? bytes[i + 2] : undefined;
      s += B64_CHARS[a >> 2];
      s += B64_CHARS[((a & 3) << 4) | (b !== undefined ? b >> 4 : 0)];
      s += b === undefined ? '=' : B64_CHARS[((b & 15) << 2) | (c !== undefined ? c >> 6 : 0)];
      s += c === undefined ? '=' : B64_CHARS[c & 63];
    }
    out += s;
  }
  return out;
}

/* ---------------- file classification ---------------- */

/**
 * 'pdf' | 'image' | 'text' for a picked file/photo asset.
 * sw162: ANY file gets a conversion attempt - unknown types
 * route to 'image', where preparePdfPayload sniffs the bytes
 * and tries, in order: direct embed, HEIC decode (web),
 * ImageManipulator transcode, and finally a text render for
 * anything that decodes as readable text. Only asset-less
 * entries (no uri at all) return null.
 */
export function classifyFileAsset(asset) {
  if (!asset?.uri) return null;
  const mime = String(asset?.mimeType || '').toLowerCase();
  const name = String(asset?.name || asset?.fileName || asset?.uri || '').toLowerCase();
  const cleanName = name.split(/[?#]/)[0];
  if (mime === 'application/pdf' || cleanName.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  // Files-app picks often carry an empty mimeType - fall back to
  // the extension so JPEG/PNG/HEIC photos are never skipped.
  if (/\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?)$/.test(cleanName)) return 'image';
  if (
    mime.startsWith('text/') ||
    /\.(txt|md|markdown|csv|log|json|xml|htm|html)$/.test(cleanName)
  ) {
    return 'text';
  }
  return 'image';
}

const HEIF_BRANDS = new Set([
  'heic', 'heix', 'heim', 'heis', 'hevm', 'hevs', 'hevc', 'hevx',
  'mif1', 'mif2', 'msf1', 'heif', 'avif', 'avis',
]);

/**
 * Real image format from magic bytes — picker mimeTypes lie (iOS
 * HEIC assets often carry none). 'jpg' | 'png' | 'heic' | 'other' | null.
 * HEIC/HEIF/AVIF are ISO-BMFF: [size] 'ftyp' [major brand] [minor]
 * [compatible brands...] — camera files use major brand 'heic' (or
 * 'mif1' on some devices), so check the major brand and the first
 * compatible brands.
 */
export function sniffImageFormat(bytes) {
  if (!bytes || bytes.length < 4) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70
  ) {
    const brand = (o) =>
      String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]).toLowerCase();
    if (HEIF_BRANDS.has(brand(8))) return 'heic';
    for (let o = 16; o + 4 <= Math.min(bytes.length, 64); o += 4) {
      if (HEIF_BRANDS.has(brand(o))) return 'heic';
    }
  }
  return 'other';
}

/**
 * Standard (WinAnsi) fonts in pdf-lib cover Latin-1 only — anything
 * outside (emoji, arrows, smart punctuation) would throw mid-build,
 * so map the common cases and drop the rest.
 */
function sanitizeForWinAnsi(text) {
  return String(text ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/•/g, '-')
    .replace(/[^\x09\x0A\x20-\x7E\xA0-\xFF]/g, '');
}

function wrapTextLines(font, text, fontSize, maxWidth) {
  const lines = [];
  for (const rawLine of sanitizeForWinAnsi(text).split(/\r?\n/)) {
    const words = rawLine.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/**
 * EXIF orientation (tag 0x0112) of a JPEG, 1-8; 1 when absent
 * or unparsable. Phone photos are usually stored landscape
 * pixels + orientation 6/8 - pdf-lib ignores EXIF, so without
 * this check a portrait photo embeds sideways (sw166).
 */
export function readJpegOrientation(bytes) {
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  const u16 = (o, le) =>
    le ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1];
  const u32 = (o, le) =>
    le
      ? (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0
      : ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  let off = 2;
  while (off + 4 <= bytes.length) {
    if (bytes[off] !== 0xff) {
      off += 1;
      continue;
    }
    const marker = bytes[off + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const segLen = (bytes[off + 2] << 8) | bytes[off + 3];
    if (segLen < 2) break;
    if (marker === 0xe1) {
      // APP1: "Exif\0\0" (6 bytes) then TIFF header: byte-order
      // (2), magic 42 (2), IFD0 offset (4).
      const tiff = off + 10;
      if (tiff + 8 > bytes.length) return 1;
      if (bytes[tiff - 6] === 0x45 && bytes[tiff - 5] === 0x78) {
        const le = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
        const be = bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d;
        if (!le && !be) return 1;
        const ifd0 = tiff + u32(tiff + 4, le);
        if (ifd0 + 2 > bytes.length) return 1;
        const count = u16(ifd0, le);
        for (let i = 0; i < count; i += 1) {
          const entry = ifd0 + 2 + i * 12;
          if (entry + 12 > bytes.length) break;
          if (u16(entry, le) === 0x0112 && u16(entry + 2, le) === 3) {
            const v = u16(entry + 8, le);
            return v >= 1 && v <= 8 ? v : 1;
          }
        }
        return 1;
      }
    }
    off += 2 + segLen;
  }
  return 1;
}

/**
 * Stored pixel dimensions of a JPEG from its SOF marker, or null
 * when unparsable. These are the RAW stored dimensions - apply
 * displaySizeForOrientation() for the EXIF-displayed size.
 */
export function readJpegSize(bytes) {
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const SOF_MARKERS = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]);
  let off = 2;
  while (off + 4 <= bytes.length) {
    if (bytes[off] !== 0xff) {
      off += 1;
      continue;
    }
    const marker = bytes[off + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const segLen = (bytes[off + 2] << 8) | bytes[off + 3];
    if (segLen < 2) break;
    if (SOF_MARKERS.has(marker) && off + 9 <= bytes.length) {
      const height = (bytes[off + 5] << 8) | bytes[off + 6];
      const width = (bytes[off + 7] << 8) | bytes[off + 8];
      if (width > 0 && height > 0) return { width, height };
      return null;
    }
    off += 2 + segLen;
  }
  return null;
}

/**
 * Displayed (EXIF-applied) dimensions for stored pixels:
 * orientations 5-8 transpose the axes, so a stored landscape
 * 4000x3000 photo displays as a portrait 3000x4000.
 */
export function displaySizeForOrientation(width, height, orientation) {
  if (orientation >= 5 && orientation <= 8) return { width: height, height: width };
  return { width, height };
}

/**
 * sw244: PDF transformation matrix [a b c d e f] that draws stored
 * JPEG pixels with the EXIF correction for `orientation` applied
 * (rotations AND the horizontal mirroring of orientations
 * 2/4/5/7), filling a pageW x pageH page. Image space is the PDF
 * unit square - (0,1) is the stored top-left corner, (1,1) top-
 * right, (0,0) bottom-left, (1,0) bottom-right - and each matrix
 * was derived from the EXIF corner mappings (row 0 / column 0
 * placement per orientation). Only used when the embedded bytes
 * still carry EXIF orientation != 1 (pdf-lib ignores EXIF, so
 * without this a portrait selfie embeds sideways/mirrored).
 */
function exifCorrectionMatrix(orientation, pageW, pageH) {
  switch (orientation) {
    case 2: // mirror horizontal
      return [-pageW, 0, 0, pageH, pageW, 0];
    case 3: // rotate 180
      return [-pageW, 0, 0, -pageH, pageW, pageH];
    case 4: // mirror vertical
      return [pageW, 0, 0, -pageH, 0, pageH];
    case 5: // transpose
      return [0, -pageH, -pageW, 0, pageW, pageH];
    case 6: // rotate 90 CW
      return [0, -pageH, pageW, 0, 0, pageH];
    case 7: // transverse
      return [0, pageH, pageW, 0, 0, 0];
    case 8: // rotate 90 CCW
      return [0, pageH, -pageW, 0, pageW, 0];
    default:
      return [pageW, 0, 0, pageH, 0, 0];
  }
}

/**
 * True when pdf-lib can embed these bytes as-is. Some JPEGs
 * (CMYK, truncated, exotic markers) sniff as 'jpg' but throw in
 * embedJpg - callers use this to route them to transcoding
 * instead of losing the page (sw154).
 */
export async function canEmbedImageBytes(bytes, format) {
  try {
    const doc = await PDFDocument.create();
    if (format === 'png') {
      await doc.embedPng(bytes);
    } else {
      await doc.embedJpg(bytes);
    }
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Build one PDF from prepared items:
 *   { kind:'image', bytes:Uint8Array, format:'jpg'|'png', name }
 *   { kind:'pdf',   bytes:Uint8Array, name }
 *   { kind:'text',  text:string, title }
 * Returns { bytes: Uint8Array, failed: string[] }.
 */
export async function buildPdfFromItems(items) {
  const doc = await PDFDocument.create();
  let regular = null;
  let bold = null;
  const getRegular = async () => {
    if (!regular) regular = await doc.embedFont(StandardFonts.Helvetica);
    return regular;
  };
  const getBold = async () => {
    if (!bold) bold = await doc.embedFont(StandardFonts.HelveticaBold);
    return bold;
  };

  const failed = [];

  for (const item of items) {
    try {
      if (item.kind === 'image') {
        const embedded =
          item.format === 'png'
            ? await doc.embedPng(item.bytes)
            : await doc.embedJpg(item.bytes);
        const { width, height } = embedded.scale(1);
        // sw244: verify the embedded (stored) pixel dimensions
        // against the intended DISPLAY aspect before drawing.
        // The payload may declare intendedWidth/intendedHeight
        // (the EXIF-applied size from preparePdfPayload); otherwise
        // the intended size is derived from the bytes' own EXIF
        // orientation. A transcoded image whose bytes are already
        // orientation 1 but whose dimensions are swapped vs intent
        // would embed sideways - fail this item rather than draw
        // it rotated/mirrored.
        const byteOrientation =
          item.format === 'jpg' ? readJpegOrientation(item.bytes) : 1;
        const derived = displaySizeForOrientation(width, height, byteOrientation);
        const intendedW = item.intendedWidth || derived.width;
        const intendedH = item.intendedHeight || derived.height;
        if (byteOrientation === 1) {
          const intendedAspect = intendedW / Math.max(intendedH, 1);
          const actualAspect = width / Math.max(height, 1);
          if (
            !intendedAspect ||
            Math.abs(actualAspect - intendedAspect) / intendedAspect > 0.03
          ) {
            throw new Error(
              `embedded image ${width}x${height} does not match intended ${intendedW}x${intendedH}`,
            );
          }
        }
        // The page is resized to the image itself: the photo fills the
        // whole page edge-to-edge (no white margins, nothing cropped).
        // The longest side is capped so multi-megapixel photos don't
        // create absurd page sizes; the aspect ratio is preserved.
        // Sized from the DISPLAY dimensions, so a portrait photo
        // always yields a vertical page (pageH > pageW).
        const longest = Math.max(intendedW, intendedH) || 1;
        const scale = Math.min(1, 1440 / longest);
        const pageW = Math.round(intendedW * scale * 100) / 100;
        const pageH = Math.round(intendedH * scale * 100) / 100;
        const page = doc.addPage([pageW, pageH]);
        if (byteOrientation === 1) {
          page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
        } else {
          // Bytes still carry EXIF orientation: pdf-lib ignores it,
          // so draw through the correction matrix (rotation plus
          // horizontal mirroring for orientations 2/4/5/7) instead
          // of embedding the stored pixels sideways/mirrored.
          const [a, b, c, d, e, f] = exifCorrectionMatrix(byteOrientation, pageW, pageH);
          const xObjectKey = page.node.newXObject('Image', embedded.ref);
          page.pushOperators(
            pushGraphicsState(),
            concatTransformationMatrix(a, b, c, d, e, f),
            drawObject(xObjectKey),
            popGraphicsState(),
          );
        }
      } else if (item.kind === 'pdf') {
        const src = await PDFDocument.load(item.bytes, { ignoreEncryption: true });
        const pages = await doc.copyPages(src, src.getPageIndices());
        for (const p of pages) doc.addPage(p);
      } else if (item.kind === 'text') {
        const font = await getRegular();
        const boldFont = await getBold();
        let page = doc.addPage([PAGE_W, PAGE_H]);
        let y = PAGE_H - MARGIN;
        const newPageIfNeeded = (needed) => {
          if (y - needed < MARGIN) {
            page = doc.addPage([PAGE_W, PAGE_H]);
            y = PAGE_H - MARGIN;
          }
        };
        if (item.title) {
          newPageIfNeeded(20);
          page.drawText(sanitizeForWinAnsi(item.title).slice(0, 80), {
            x: MARGIN,
            y: y - 13,
            size: 13,
            font: boldFont,
            color: rgb(0.1, 0.1, 0.1),
          });
          y -= 24;
        }
        const maxWidth = PAGE_W - MARGIN * 2;
        for (const line of wrapTextLines(font, item.text, TEXT_SIZE, maxWidth)) {
          newPageIfNeeded(TEXT_LEADING);
          if (line) {
            page.drawText(line, {
              x: MARGIN,
              y: y - TEXT_SIZE,
              size: TEXT_SIZE,
              font,
              color: rgb(0.1, 0.1, 0.1),
            });
          }
          y -= TEXT_LEADING;
        }
      }
    } catch (e) {
      failed.push(item.name || item.title || 'item');
    }
  }

  if (doc.getPageCount() === 0) {
    throw new Error('Nothing could be converted into a PDF.');
  }
  const bytes = await doc.save();
  return { bytes, failed };
}
