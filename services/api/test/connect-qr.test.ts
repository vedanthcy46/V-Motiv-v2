import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { generateBrandedConnectQrPng } from '../src/connect-qr.js';

describe('V MOTIV Branded Connect QR Code Generator', () => {
  it('generates a 1024x1024 PhonePe/GPay-style QR PNG with V MOTIV App Logo in the center', () => {
    const sampleUrl = 'https://www.vmotiv.in/connect/v2SampleTokenAbCdEf1234567890GhIjKlMnOpQrStUv';
    const pngBuffer = generateBrandedConnectQrPng(sampleUrl, { size: 1024 });

    expect(pngBuffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);

    const parsed = PNG.sync.read(pngBuffer);
    expect(parsed.width).toBe(1024);
    expect(parsed.height).toBe(1024);

    // Helper to read RGBA pixel at (x, y)
    const pixelAt = (x: number, y: number) => {
      const i = (y * parsed.width + x) * 4;
      return [parsed.data[i]!, parsed.data[i + 1]!, parsed.data[i + 2]!, parsed.data[i + 3]!] as const;
    };

    // 1. Quiet zone corner (0, 0) must be pure white
    expect(pixelAt(0, 0)).toEqual([255, 255, 255, 255]);

    // 2. Center protective white halo ring exists around the badge (e.g. offset ~114px from center)
    const haloPx = pixelAt(512 + 114, 512);
    expect(haloPx[0]).toBeGreaterThan(240);
    expect(haloPx[1]).toBeGreaterThan(240);
    expect(haloPx[2]).toBeGreaterThan(240);

    // 3. Center area must contain V MOTIV App Logo colors: Navy (#061A38), White emblem details, and Gold wing (#F7B503)
    let navyCount = 0;
    let goldCount = 0;
    let whiteEmblemCount = 0;
    for (let y = 430; y <= 594; y++) {
      for (let x = 430; x <= 594; x++) {
        const [r, g, b] = pixelAt(x, y);
        if (r < 25 && g < 45 && b < 80) navyCount++;
        if (r > 210 && g > 145 && g < 210 && b < 45) goldCount++;
        if (r > 235 && g > 235 && b > 235) whiteEmblemCount++;
      }
    }
    expect(navyCount).toBeGreaterThan(5000);
    expect(goldCount).toBeGreaterThan(300);
    expect(whiteEmblemCount).toBeGreaterThan(1000);
  });

  it('scales cleanly for alternate print sizes and preserves deterministic finder corners', () => {
    const sampleUrl = 'https://www.vmotiv.in/connect/anotherValidToken123456789012345678901234';
    const pngBuffer = generateBrandedConnectQrPng(sampleUrl, { size: 512 });
    const parsed = PNG.sync.read(pngBuffer);
    expect(parsed.width).toBe(512);
    expect(parsed.height).toBe(512);

    // Finder squares near outer margin should stay dark navy (not occluded by center badge)
    let finderDarkCount = 0;
    for (let y = 20; y < 140; y++) {
      for (let x = 20; x < 140; x++) {
        const i = (y * 512 + x) * 4;
        if (parsed.data[i]! < 20 && parsed.data[i + 2]! < 80) finderDarkCount++;
      }
    }
    expect(finderDarkCount).toBeGreaterThan(1500);
  });
});
