import { describe, expect, it, vi } from 'vitest';
import { PNG } from 'pngjs';
import { generateBrandedConnectQrPng } from '../src/connect-qr.js';
import { PrismaConnectStore } from '../src/connect-store.js';

describe('V MOTIV Branded Connect QR Code Generator', () => {
  it('generates the 1600x900 printable sticker card with branded QR on left and instructions panel on right', () => {
    const sampleUrl = 'https://www.vmotiv.in/connect/v2SampleTokenAbCdEf1234567890GhIjKlMnOpQrStUv';
    const pngBuffer = generateBrandedConnectQrPng(sampleUrl);

    expect(pngBuffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);

    const parsed = PNG.sync.read(pngBuffer);
    expect(parsed.width).toBe(1600);
    expect(parsed.height).toBe(900);

    const pixelAt = (x: number, y: number) => {
      const i = (y * parsed.width + x) * 4;
      return [parsed.data[i]!, parsed.data[i + 1]!, parsed.data[i + 2]!, parsed.data[i + 3]!] as const;
    };

    // 1. Left panel outer quiet zone & left QR center (x=77..717, y=116..756 => center 397, 436)
    expect(pixelAt(0, 0)).toEqual([255, 255, 255, 255]);

    // Left QR center must include V MOTIV App Logo colors (Navy, Gold wing, White emblem)
    let navyCount = 0;
    let goldCount = 0;
    let whiteEmblemCount = 0;
    for (let y = 390; y <= 482; y++) {
      for (let x = 351; x <= 443; x++) {
        const [r, g, b] = pixelAt(x, y);
        if (r < 25 && g < 45 && b < 80) navyCount++;
        if (r > 210 && g > 145 && g < 210 && b < 45) goldCount++;
        if (r > 235 && g > 235 && b > 235) whiteEmblemCount++;
      }
    }
    expect(navyCount).toBeGreaterThan(2000);
    expect(goldCount).toBeGreaterThan(100);
    expect(whiteEmblemCount).toBeGreaterThan(400);

    // 2. Vertical Gold divider bar at x=785 separating left QR & right instructions
    const dividerPx = pixelAt(785, 450);
    expect(dividerPx[0]).toBeGreaterThan(230);
    expect(dividerPx[1]).toBeGreaterThan(165);
    expect(dividerPx[2]).toBeLessThan(30);

    // 3. Right instructions/steps panel has V MOTIV Navy backdrop & gold/white content
    const rightBgPx = pixelAt(1560, 450);
    expect(rightBgPx[0]).toBeLessThan(20);
    expect(rightBgPx[2]).toBeLessThan(100);
  });

  it('supports standalone qr-only PhonePe/GPay style square output at custom sizes', () => {
    const sampleUrl = 'https://www.vmotiv.in/connect/anotherValidToken123456789012345678901234';
    const pngBuffer = generateBrandedConnectQrPng(sampleUrl, { layout: 'qr-only', size: 1024 });
    const parsed = PNG.sync.read(pngBuffer);
    expect(parsed.width).toBe(1024);
    expect(parsed.height).toBe(1024);

    // Center protective white halo exists around the center badge
    const i = (512 * 1024 + (512 + 114)) * 4;
    expect(parsed.data[i]!).toBeGreaterThan(240);
    expect(parsed.data[i + 1]!).toBeGreaterThan(240);
    expect(parsed.data[i + 2]!).toBeGreaterThan(240);

    // Finder corners remain sharp navy (never occluded by center badge)
    let finderDarkCount = 0;
    for (let y = 30; y < 180; y++) {
      for (let x = 30; x < 180; x++) {
        const idx = (y * 1024 + x) * 4;
        if (parsed.data[idx]! < 20 && parsed.data[idx + 2]! < 80) finderDarkCount++;
      }
    }
    expect(finderDarkCount).toBeGreaterThan(3000);
  });

  it('exposes separate qrImageUrl for in-app view and stickerImageUrl for download/share card', async () => {
    const vehicle = { id: 'veh-1', userId: 'usr-1', make: 'Tata', model: 'Nexon', year: 2024, registrationNumber: 'KA01AB1234', connectStatus: 'NOT_CONNECTED', isArchived: false };
    const links: any[] = [];
    const mockDb: any = {
      user: { findFirst: vi.fn().mockResolvedValue({ id: 'usr-1' }) },
      customerVehicle: { findFirst: vi.fn().mockResolvedValue(vehicle), update: vi.fn().mockResolvedValue(vehicle) },
      customerGarageConnectLink: {
        findFirst: vi.fn(async () => links[0] ?? null),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn(async ({ data }: any) => { const r = { id: 'lnk-1', createdAt: new Date(), ...data }; links.push(r); return r; }),
      },
      connectNotificationReference: { count: vi.fn().mockResolvedValue(0) },
      connectCallSessionReference: { count: vi.fn().mockResolvedValue(0) },
      connectIntegrationAuditEvent: { create: vi.fn().mockResolvedValue({}) },
      $transaction: vi.fn(async (cb: any) => cb(mockDb)),
    };
    const store = new PrismaConnectStore(mockDb, undefined, async () => ({
      secureUrl: 'https://res.cloudinary.com/vmotiv/image/upload/connect-card-1.png',
      publicId: 'vmotiv/connect-stickers/connect-card-1',
      qrOnlyUrl: 'https://res.cloudinary.com/vmotiv/image/upload/connect-qr-1.png',
      qrOnlyPublicId: 'vmotiv/connect-stickers/connect-qr-1',
    }));

    const issued = await store.issueSticker('fb-1', 'veh-1');
    expect(issued.stickerImageUrl).toBe('https://res.cloudinary.com/vmotiv/image/upload/connect-card-1.png');
    expect(issued.qrImageUrl).toBe('https://res.cloudinary.com/vmotiv/image/upload/connect-qr-1.png');

    const status = await store.getConnectStatus('fb-1', 'veh-1');
    expect(status.link?.stickerImageUrl).toBe('https://res.cloudinary.com/vmotiv/image/upload/connect-card-1.png');
    expect(status.link?.qrImageUrl).toBe('https://res.cloudinary.com/vmotiv/image/upload/connect-qr-1.png');
  });
});
