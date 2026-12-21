import request from 'supertest';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { AdminActor, AdminStore } from '../src/admin-store.js';
import { HttpError } from '../src/errors.js';
import {
  FESTIVAL_TEMPLATES,
  computeEffectiveFestivalStatus,
  isAllowedFestivalMediaUrl,
  selectActiveFestivalCampaign,
} from '../src/festivals/schema.js';
import { FestivalStore } from '../src/festivals/store.js';

const NOW = new Date('2026-12-24T12:00:00.000Z');
const OPS_UID = 'ops-firebase-uid';
const OPS_USER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_UID = 'admin-firebase-uid';
const ADMIN_USER_ID = '22222222-2222-4222-8222-222222222222';
const CLOUD = 'vmotiv';

function makeInMemoryFestivalDb() {
  const campaigns: any[] = [];
  const audits: any[] = [];
  const interactions: any[] = [];
  const auditEvents: any[] = [];
  const employees: any[] = [
    {
      userId: OPS_USER_ID,
      role: 'OPERATIONS_MANAGER',
      active: true,
      status: 'ACTIVE',
      permissions: ['festival.manage'],
      roleAssignments: [{ role: { key: 'OPERATIONS_MANAGER' } }],
      user: { firebaseUid: OPS_UID, status: 'ACTIVE' },
    },
    {
      userId: ADMIN_USER_ID,
      role: 'ADMIN',
      active: true,
      status: 'ACTIVE',
      permissions: ['admin.portal.access', 'festival.publish'],
      roleAssignments: [{ role: { key: 'ADMIN' } }],
      user: { firebaseUid: ADMIN_UID, status: 'ACTIVE' },
    },
  ];

  let seq = 1;
  const nextUuid = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  const hydrate = (c: any, include: any = {}) => ({
    ...c,
    ...(include?.audits ? { audits: audits.filter((a) => a.campaignId === c.id) } : {}),
  });

  const db: any = {
    employee: {
      findFirst: vi.fn(async ({ where }: any) => {
        const uid = where?.user?.firebaseUid;
        return employees.find((e) => e.user.firebaseUid === uid) ?? null;
      }),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    user: {
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(async () => null),
    },
    auditEvent: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextUuid(), createdAt: new Date(), ...data };
        auditEvents.push(row);
        return row;
      }),
    },
    festivalAuditEvent: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextUuid(), createdAt: new Date(), ...data };
        audits.push(row);
        return row;
      }),
    },
    festivalUserInteraction: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextUuid(), createdAt: new Date(), ...data };
        interactions.push(row);
        return row;
      }),
      groupBy: vi.fn(async ({ where }: any) => {
        const counts = new Map<string, number>();
        for (const item of interactions) {
          if (item.campaignId !== where.campaignId) continue;
          counts.set(item.eventType, (counts.get(item.eventType) ?? 0) + 1);
        }
        return [...counts.entries()].map(([eventType, count]) => ({ eventType, _count: { _all: count } }));
      }),
    },
    festivalThemeConfig: {
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const found = campaigns.find((c) => c.id === where.campaignId);
        if (found) {
          found.theme = { id: found.theme?.id ?? nextUuid(), campaignId: found.id, config: update.config ?? create.config };
        }
        return found?.theme;
      }),
    },
    festivalScreenConfig: {
      deleteMany: vi.fn(async ({ where }: any) => {
        const found = campaigns.find((c) => c.id === where.campaignId);
        if (found) found.screenConfigs = [];
      }),
      createMany: vi.fn(async ({ data }: any) => {
        for (const row of data) {
          const found = campaigns.find((c) => c.id === row.campaignId);
          if (found) found.screenConfigs.push({ id: nextUuid(), ...row });
        }
      }),
    },
    festivalAsset: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextUuid(), createdAt: new Date(), ...data };
        const found = campaigns.find((c) => c.id === data.campaignId);
        if (found) found.assets.push(row);
        return row;
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        const found = campaigns.find((c) => c.id === where.campaignId);
        return found?.assets.find((a: any) => a.id === where.id) ?? null;
      }),
      delete: vi.fn(async ({ where }: any) => {
        for (const c of campaigns) {
          c.assets = c.assets.filter((a: any) => a.id !== where.id);
        }
      }),
    },
    festivalCampaign: {
      findMany: vi.fn(async ({ where, include }: any = {}) => {
        let list = [...campaigns];
        if (where?.status?.in) {
          list = list.filter((c) => where.status.in.includes(c.status));
        }
        if (where?.approvedAt?.not === null) {
          list = list.filter((c) => c.approvedAt != null);
        }
        if (where?.publishedAt?.not === null) {
          list = list.filter((c) => c.publishedAt != null);
        }
        if (where?.startsAt?.lte) {
          list = list.filter((c) => new Date(c.startsAt) <= new Date(where.startsAt.lte));
        }
        if (where?.endsAt?.gt) {
          list = list.filter((c) => new Date(c.endsAt) > new Date(where.endsAt.gt));
        }
        return list.map((c) => hydrate(c, include));
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const found = campaigns.find((c) => c.id === where.id);
        return found ? hydrate(found, include) : null;
      }),
      create: vi.fn(async ({ data, include }: any) => {
        const id = nextUuid();
        const row: any = {
          id,
          createdAt: new Date(NOW),
          updatedAt: new Date(NOW),
          approvedAt: null,
          approvedById: null,
          publishedAt: null,
          publishedById: null,
          submittedAt: null,
          submittedById: null,
          pausedAt: null,
          pausedById: null,
          cancelledAt: null,
          cancelledById: null,
          rejectionReason: null,
          ...data,
          theme: { id: nextUuid(), campaignId: id, config: data.theme.create.config },
          assets: [],
          screenConfigs: (data.screenConfigs?.create ?? []).map((s: any) => ({ id: nextUuid(), campaignId: id, ...s })),
        };
        if (data.audits?.create) {
          audits.push({ id: nextUuid(), campaignId: id, createdAt: new Date(NOW), ...data.audits.create });
        }
        campaigns.push(row);
        return hydrate(row, include);
      }),
      update: vi.fn(async ({ where, data, include }: any) => {
        const found = campaigns.find((c) => c.id === where.id);
        if (!found) throw new Error('NOT_FOUND');
        Object.assign(found, data, { updatedAt: new Date() });
        return hydrate(found, include);
      }),
      delete: vi.fn(async ({ where }: any) => {
        const idx = campaigns.findIndex((c) => c.id === where.id);
        if (idx >= 0) campaigns.splice(idx, 1);
      }),
    },
    $transaction: vi.fn(async (fn: any) => fn(db)),
    _raw: { campaigns, audits, auditEvents, interactions },
  };
  return db;
}

function setupApp() {
  const db = makeInMemoryFestivalDb();
  const festivals = new FestivalStore(db, () => CLOUD);

  const verify = vi.fn(async (token: string) => {
    if (token === 'ops-token') {
      return {
        uid: OPS_UID,
        email: 'ops@vmotiv.in',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      } as DecodedIdToken;
    }
    if (token === 'admin-token') {
      return {
        uid: ADMIN_UID,
        email: 'admin@vmotiv.in',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com', sign_in_second_factor: 'totp' },
      } as DecodedIdToken;
    }
    if (token === 'admin-no-mfa') {
      return {
        uid: ADMIN_UID,
        email: 'admin@vmotiv.in',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      } as DecodedIdToken;
    }
    throw new HttpError(401, 'UNAUTHORIZED');
  });

  const adminActor: AdminActor = {
    userId: ADMIN_USER_ID,
    firebaseUid: ADMIN_UID,
    email: 'admin@vmotiv.in',
    displayName: 'Admin User',
    employeeCode: 'VM-ADM-1',
    designation: 'Administrator',
    status: 'ACTIVE',
    mfaStatus: 'COMPLIANT',
    roles: ['ADMIN'],
    permissions: ['admin.portal.access', 'festival.publish'],
    branches: [],
  };

  const admin = {
    actor: vi.fn(async (uid: string) => {
      if (uid === ADMIN_UID) return adminActor;
      throw new HttpError(403, 'ADMIN_ACCESS_DENIED');
    }),
  } as unknown as AdminStore;

  const app = createApp({
    verify,
    store: { sync: vi.fn(), find: vi.fn(), ready: vi.fn() },
    webOrigin: 'https://vmotiv.in',
    adminWebOrigin: 'https://admin.vmotiv.in',
    admin,
    festivals,
    db,
    revokeTokens: vi.fn().mockResolvedValue(undefined),
  });

  return { app, db, festivals };
}

describe('Festival Experience Engine — Security, Lifecycle & RBAC', () => {
  it('blocks SVG, HTML, JS, HTTP, and untrusted hosts for festival assets', () => {
    const validPng = `https://res.cloudinary.com/${CLOUD}/image/upload/v1/festivals/christmas-banner.png`;
    expect(isAllowedFestivalMediaUrl(validPng, CLOUD)).toBe(true);
    expect(isAllowedFestivalMediaUrl(`https://res.cloudinary.com/${CLOUD}/image/upload/v1/festivals/payload.svg`, CLOUD)).toBe(false);
    expect(isAllowedFestivalMediaUrl(`https://res.cloudinary.com/${CLOUD}/raw/upload/v1/festivals/evil.html`, CLOUD)).toBe(false);
    expect(isAllowedFestivalMediaUrl('https://evil.example/christmas.png', CLOUD)).toBe(false);
    expect(isAllowedFestivalMediaUrl(`http://res.cloudinary.com/${CLOUD}/image/upload/a.png`, CLOUD)).toBe(false);
  });

  it('computes effective status and selects highest-priority active campaign cleanly', () => {
    const future = new Date(NOW.getTime() + 2 * 24 * 3600 * 1000);
    const past = new Date(NOW.getTime() - 2 * 24 * 3600 * 1000);
    const startPast = new Date(NOW.getTime() - 3600 * 1000);

    expect(computeEffectiveFestivalStatus({ status: 'APPROVED', startsAt: future, endsAt: new Date(future.getTime() + 3600_000), publishedAt: startPast }, NOW)).toBe('SCHEDULED');
    expect(computeEffectiveFestivalStatus({ status: 'SCHEDULED', startsAt: startPast, endsAt: past, publishedAt: startPast }, NOW)).toBe('EXPIRED');
    expect(computeEffectiveFestivalStatus({ status: 'PAUSED', startsAt: startPast, endsAt: future, publishedAt: startPast }, NOW)).toBe('PAUSED');

    const winner = selectActiveFestivalCampaign(
      [
        {
          id: 'low',
          status: 'ACTIVE',
          startsAt: startPast,
          endsAt: future,
          approvedAt: startPast,
          publishedAt: startPast,
          priority: 10,
          targetAudience: 'ALL',
          targetCities: [],
          createdAt: startPast,
        },
        {
          id: 'high',
          status: 'ACTIVE',
          startsAt: startPast,
          endsAt: future,
          approvedAt: startPast,
          publishedAt: startPast,
          priority: 50,
          targetAudience: 'ALL',
          targetCities: [],
          createdAt: startPast,
        },
        {
          id: 'unapproved',
          status: 'PENDING_APPROVAL',
          startsAt: startPast,
          endsAt: future,
          approvedAt: null,
          publishedAt: null,
          priority: 999,
          targetAudience: 'ALL',
          targetCities: [],
          createdAt: startPast,
        },
      ],
      { now: NOW },
    );

    expect(winner?.id).toBe('high');
  });

  it('enforces Operations vs Admin RBAC, approval workflow, pause/resume/cancel, and active public endpoint', async () => {
    const { app, db } = setupApp();
    const xmas = FESTIVAL_TEMPLATES.find((t) => t.key === 'CHRISTMAS')!;
    const startsAt = new Date(Date.now() - 60_000).toISOString();
    const endsAt = new Date(Date.now() + 86_400_000).toISOString();

    // 1. Operations creates Christmas campaign
    const createRes = await request(app)
      .post('/api/v2/operations/festivals')
      .set('Authorization', 'Bearer ops-token')
      .send({
        name: 'Christmas 2026',
        category: 'Seasonal & Holiday',
        templateKey: 'CHRISTMAS',
        startsAt,
        endsAt,
        timezone: 'Asia/Kolkata',
        priority: 25,
        targetAudience: 'ALL',
        theme: xmas.theme,
      });
    expect(createRes.status).toBe(201);
    const campaignId = createRes.body.id;
    expect(createRes.body.status).toBe('DRAFT');

    // 2. Draft campaign never appears publicly
    const pubBefore = await request(app).get('/api/v2/festivals/active');
    expect(pubBefore.status).toBe(200);
    expect(pubBefore.body.activeCampaign).toBeNull();

    // 3. Operations uploads valid raster asset, blocked on SVG
    const badAsset = await request(app)
      .post(`/api/v2/operations/festivals/${campaignId}/assets`)
      .set('Authorization', 'Bearer ops-token')
      .send({
        kind: 'BANNER',
        url: `https://res.cloudinary.com/${CLOUD}/image/upload/v1/festivals/bad.svg`,
      });
    expect(badAsset.status).toBe(400);

    const goodAsset = await request(app)
      .post(`/api/v2/operations/festivals/${campaignId}/assets`)
      .set('Authorization', 'Bearer ops-token')
      .send({
        kind: 'BANNER',
        url: `https://res.cloudinary.com/${CLOUD}/image/upload/v1/festivals/xmas-hero.png`,
        label: 'Christmas Banner',
      });
    expect(goodAsset.status).toBe(201);

    // 4. Operations submits for Admin approval
    const submitRes = await request(app)
      .post(`/api/v2/operations/festivals/${campaignId}/submit`)
      .set('Authorization', 'Bearer ops-token');
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.status).toBe('PENDING_APPROVAL');

    // 5. Operations cannot bypass Admin approval or publish
    const opsPublish = await request(app)
      .post(`/api/v2/admin/festivals/${campaignId}/publish`)
      .set('Authorization', 'Bearer ops-token');
    expect(opsPublish.status).toBe(403);

    // Admin without MFA is also blocked
    const noMfa = await request(app)
      .post(`/api/v2/admin/festivals/${campaignId}/approve`)
      .set('Authorization', 'Bearer admin-no-mfa');
    expect(noMfa.status).toBe(403);
    expect(noMfa.body.code).toBe('ADMIN_MFA_REQUIRED');

    // 6. Pending campaign still never appears publicly
    const pubPending = await request(app).get('/api/v2/festivals/active');
    expect(pubPending.body.activeCampaign).toBeNull();

    // 7. Admin approves and publishes
    const approveRes = await request(app)
      .post(`/api/v2/admin/festivals/${campaignId}/approve`)
      .set('Authorization', 'Bearer admin-token')
      .send({ reason: 'Approved for Christmas rollout' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.status).toBe('APPROVED');

    const publishRes = await request(app)
      .post(`/api/v2/admin/festivals/${campaignId}/publish`)
      .set('Authorization', 'Bearer admin-token');
    expect(publishRes.status).toBe(200);
    expect(publishRes.body.status).toBe('ACTIVE');

    // 8. Customer endpoint now serves active Christmas campaign with serverNow
    const pubActive = await request(app).get('/api/v2/festivals/active');
    expect(pubActive.status).toBe(200);
    expect(pubActive.body.serverNow).toBeTruthy();
    expect(pubActive.body.activeCampaign.id).toBe(campaignId);
    expect(pubActive.body.activeCampaign.templateKey).toBe('CHRISTMAS');
    expect(pubActive.body.activeCampaign.assets).toHaveLength(1);

    // 9. Customer records interaction and Admin sees analytics + audit trail
    const trackRes = await request(app)
      .post('/api/v2/festivals/interactions')
      .send({ campaignId, eventType: 'GREETING_SHOWN', screenKey: 'HOME' });
    expect(trackRes.status).toBe(200);
    expect(trackRes.body.recorded).toBe(true);

    const detailRes = await request(app)
      .get(`/api/v2/admin/festivals/${campaignId}`)
      .set('Authorization', 'Bearer admin-token');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.analytics.greetingShown).toBe(1);
    expect(detailRes.body.audits.length).toBeGreaterThanOrEqual(4);

    // 10. Pausing immediately stops active delivery; resuming restores it; cancelling stops it permanently
    const pauseRes = await request(app)
      .post(`/api/v2/admin/festivals/${campaignId}/pause`)
      .set('Authorization', 'Bearer admin-token')
      .send({ reason: 'Temporary copy tweak' });
    expect(pauseRes.body.status).toBe('PAUSED');
    expect((await request(app).get('/api/v2/festivals/active')).body.activeCampaign).toBeNull();

    const resumeRes = await request(app)
      .post(`/api/v2/admin/festivals/${campaignId}/resume`)
      .set('Authorization', 'Bearer admin-token');
    expect(resumeRes.body.status).toBe('ACTIVE');
    expect((await request(app).get('/api/v2/festivals/active')).body.activeCampaign.id).toBe(campaignId);

    const cancelRes = await request(app)
      .post(`/api/v2/admin/festivals/${campaignId}/cancel`)
      .set('Authorization', 'Bearer admin-token')
      .send({ reason: 'Campaign ended early' });
    expect(cancelRes.body.status).toBe('CANCELLED');
    expect((await request(app).get('/api/v2/festivals/active')).body.activeCampaign).toBeNull();

    expect(db._raw.auditEvents.length).toBeGreaterThanOrEqual(6);
  });
});
