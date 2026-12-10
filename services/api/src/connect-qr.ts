import zlib from 'node:zlib';
import QRCode from 'qrcode';
import { VMOTIV_QR_LOGO_RGBA_ZLIB_B64, VMOTIV_QR_LOGO_SIZE } from './connect-qr-logo.js';

const DEFAULT_OUTPUT_SIZE = 1024;
const QUIET_ZONE_MODULES = 3;

// V MOTIV brand colors (Navy #061A38, Gold #F7B503, White #FFFFFF)
const NAVY: readonly [number, number, number] = [6, 26, 56];
const GOLD: readonly [number, number, number] = [247, 181, 3];
const WHITE: readonly [number, number, number] = [255, 255, 255];

let cachedLogoRgba: Uint8Array | null = null;

function getLogoRgba(): Uint8Array {
  if (!cachedLogoRgba) {
    cachedLogoRgba = new Uint8Array(
      zlib.inflateSync(Buffer.from(VMOTIV_QR_LOGO_RGBA_ZLIB_B64, 'base64')),
    );
  }
  return cachedLogoRgba;
}

/** Precomputed IEEE 802.3 CRC-32 lookup table for pure-JS PNG chunk encoding. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Buffer {
  const len = data.length;
  const chunk = Buffer.allocUnsafe(12 + len);
  chunk.writeUInt32BE(len, 0);
  chunk.write(type, 4, 4, 'ascii');
  if (len > 0) Buffer.from(data.buffer, data.byteOffset, data.byteLength).copy(chunk, 8);
  const crc = crc32(chunk.subarray(4, 8 + len));
  chunk.writeUInt32BE(crc, 8 + len);
  return chunk;
}

/**
 * Pure-JS PNG encoder over node:zlib (works identically in Node.js and Cloudflare Workers
 * without relying on native sharp/canvas bindings or runtime asset filesystem paths).
 */
function encodePngRgba(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const rawScanlines = Buffer.allocUnsafe(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const dstOffset = y * (1 + stride);
    rawScanlines[dstOffset] = 0; // PNG filter type 0 (None)
    const srcOffset = y * stride;
    Buffer.from(rgba.buffer, rgba.byteOffset + srcOffset, stride).copy(rawScanlines, dstOffset + 1);
  }

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression deflate
  ihdr[11] = 0; // filter adaptive
  ihdr[12] = 0; // no interlace

  const idat = zlib.deflateSync(rawScanlines, { level: 6 });

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', new Uint8Array(0)),
  ]);
}

/** Signed distance to a rounded square centered at (0, 0) with half-extent `h` and corner radius `r`. */
function roundedSquareSdf(dx: number, dy: number, halfExtent: number, radius: number): number {
  const qx = Math.abs(dx) - (halfExtent - radius);
  const qy = Math.abs(dy) - (halfExtent - radius);
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  return Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0) - radius;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function blendPixel(
  canvas: Uint8Array,
  idx: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
) {
  if (alpha <= 0) return;
  if (alpha >= 1) {
    canvas[idx] = r;
    canvas[idx + 1] = g;
    canvas[idx + 2] = b;
    canvas[idx + 3] = 255;
    return;
  }
  const inv = 1 - alpha;
  canvas[idx] = Math.round(canvas[idx]! * inv + r * alpha);
  canvas[idx + 1] = Math.round(canvas[idx + 1]! * inv + g * alpha);
  canvas[idx + 2] = Math.round(canvas[idx + 2]! * inv + b * alpha);
  canvas[idx + 3] = 255;
}

/**
 * Generates a high-error-correction ('H', 30% recovery) V MOTIV Connect QR sticker PNG
 * with the V MOTIV App Logo framed in a PhonePe/GPay-style center badge.
 */
export function generateBrandedConnectQrPng(
  publicUrl: string,
  options?: { size?: number },
): Buffer {
  const size = Math.max(512, Math.min(2048, Math.round(options?.size ?? DEFAULT_OUTPUT_SIZE)));
  const qr = QRCode.create(publicUrl, { errorCorrectionLevel: 'H' });
  const moduleCount = qr.modules.size;
  const totalCells = moduleCount + QUIET_ZONE_MODULES * 2;
  const cellPx = Math.max(4, Math.floor(size / totalCells));
  const gridPx = totalCells * cellPx;
  const offset = Math.floor((size - gridPx) / 2);

  // Fill white background
  const canvas = new Uint8Array(size * size * 4);
  canvas.fill(255);

  // Paint sharp integer-aligned navy QR modules
  for (let row = 0; row < moduleCount; row++) {
    const pyStart = offset + (row + QUIET_ZONE_MODULES) * cellPx;
    for (let col = 0; col < moduleCount; col++) {
      if (!qr.modules.get(row, col)) continue;
      const pxStart = offset + (col + QUIET_ZONE_MODULES) * cellPx;
      for (let dy = 0; dy < cellPx; dy++) {
        const yOff = (pyStart + dy) * size;
        for (let dx = 0; dx < cellPx; dx++) {
          const idx = (yOff + pxStart + dx) * 4;
          canvas[idx] = NAVY[0];
          canvas[idx + 1] = NAVY[1];
          canvas[idx + 2] = NAVY[2];
          canvas[idx + 3] = 255;
        }
      }
    }
  }

  // PhonePe/GPay-style center emblem:
  // Keeps center cutout <= 24% of QR width (under 6% area, well within Level H 30% recovery).
  const scale = size / DEFAULT_OUTPUT_SIZE;
  const center = size / 2;
  const logoRgba = getLogoRgba();
  const logoHalf = (VMOTIV_QR_LOGO_SIZE * scale) / 2; // 98px at 1024
  const logoRadius = 34 * scale;

  const goldRingHalf = 104 * scale; // crisp 3px gold trim frame
  const goldRingRadius = 38 * scale;

  const haloHalf = 122 * scale; // white protective padding separating QR dots from badge
  const haloRadius = 48 * scale;

  const minBound = Math.max(0, Math.floor(center - haloHalf - 2));
  const maxBound = Math.min(size - 1, Math.ceil(center + haloHalf + 2));

  for (let y = minBound; y <= maxBound; y++) {
    const dy = y + 0.5 - center;
    for (let x = minBound; x <= maxBound; x++) {
      const dx = x + 0.5 - center;
      const idx = (y * size + x) * 4;

      // 1. White outer protective cutout halo
      const haloDist = roundedSquareSdf(dx, dy, haloHalf, haloRadius);
      if (haloDist > 1) continue;
      const haloAlpha = clamp01(0.75 - haloDist);
      blendPixel(canvas, idx, WHITE[0], WHITE[1], WHITE[2], haloAlpha);

      // 2. Subtle gold border frame
      const goldDist = roundedSquareSdf(dx, dy, goldRingHalf, goldRingRadius);
      if (goldDist <= 1) {
        const goldAlpha = clamp01(0.75 - goldDist);
        blendPixel(canvas, idx, GOLD[0], GOLD[1], GOLD[2], goldAlpha);
      }

      // 3. White inner lip between gold trim and navy app logo (PhonePe/GPay depth)
      const innerGapHalf = logoHalf + 3 * scale;
      const innerGapRadius = logoRadius + 2 * scale;
      const innerGapDist = roundedSquareSdf(dx, dy, innerGapHalf, innerGapRadius);
      if (innerGapDist <= 1) {
        const gapAlpha = clamp01(0.75 - innerGapDist);
        blendPixel(canvas, idx, WHITE[0], WHITE[1], WHITE[2], gapAlpha);
      }

      // 4. V MOTIV App Logo badge
      const logoDist = roundedSquareSdf(dx, dy, logoHalf, logoRadius);
      if (logoDist <= 1) {
        const logoAlpha = clamp01(0.75 - logoDist);
        const u = ((dx + logoHalf) / (logoHalf * 2)) * (VMOTIV_QR_LOGO_SIZE - 1);
        const v = ((dy + logoHalf) / (logoHalf * 2)) * (VMOTIV_QR_LOGO_SIZE - 1);
        const lx = Math.max(0, Math.min(VMOTIV_QR_LOGO_SIZE - 1, Math.round(u)));
        const ly = Math.max(0, Math.min(VMOTIV_QR_LOGO_SIZE - 1, Math.round(v)));
        const srcIdx = (ly * VMOTIV_QR_LOGO_SIZE + lx) * 4;
        blendPixel(
          canvas,
          idx,
          logoRgba[srcIdx]!,
          logoRgba[srcIdx + 1]!,
          logoRgba[srcIdx + 2]!,
          logoAlpha * (logoRgba[srcIdx + 3]! / 255),
        );
      }
    }
  }

  return encodePngRgba(size, size, canvas);
}
