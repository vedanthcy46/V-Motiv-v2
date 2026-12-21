import request from 'supertest';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { AdminActor, AdminStore } from '../src/admin-store.js';
import { HttpError } from '../src/errors.js';
import {
  extractYouTubeHandleFromUrl,
  isValidYouTubeHandle,
  normalizeYouTubeChannelUrl,
  shouldPromptYouTubeOnboarding,
} from '../src/brand-social/schema.js';
import { BrandSocialStore } from '../src/brand-social/store.js';

const CUSTOMER_UID = 'cust-firebase-1';
const CUSTOMER_USER_ID = '33333333-3333-4333-8333-333333333333';
const ADMIN_UID = 'admin-firebase-1';
const ADMIN_USER_ID = '44444444-4444-4444-8444-444444444444';

function makeSocialDb() {
  let configRow: any = null;
  const interactions: any[] = [];
  const auditEvents: any[] = [];

  const db: any = {
    employee: {
      findFirst: vi.fn(async () => null),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    user: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.firebaseUid === CUSTOMER_UID) return { id: CUSTOMER_USER_ID };
        return null;
      }),
      findFirst: vi.fn(async () => null),
    },
    auditEvent: {
      create: vi.fn(async ({ data }: any) => {
        auditEvents.push(data);
        return { id: 'audit-1', ...data };
      }),
    },
    brandSocialConfig: {
      findUnique: vi.fn(async () => configRow),
      upsert: vi.fn(async ({ create, update }: any) => {
        configRow = configRow ? { ...configRow, ...update, updatedAt: new Date() } : { ...create, createdAt: new Date(), updatedAt: new Date() };
        return configRow;
      }),
    },
    customerOnboardingInteraction: {
      findUnique: vi.fn(async ({ where }: any) => {
        const key = where.userId_promptKey;
        return interactions.find((i) => i.userId === key.userId && i.promptKey === key.promptKey) ?? null;
      }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = where.userId_promptKey;
        const idx = interactions.findIndex((i) => i.userId === key.userId && i.promptKey === key.promptKey);
        if (idx >= 0) {
          const cur = interactions[idx];
          const next = { ...cur, ...update };
          if (update.shownCount?.increment) {
            next.shownCount = cur.shownCount + update.shownCount.increment;
          }
          interactions[idx] = next;
          return next;
        }
        const row = { id: 'int-1', ...create, createdAt: new Date(), updatedAt: new Date() };
        interactions.push(row);
        return row;
      }),
      groupBy: vi.fn(async () => []),
    },
    $transaction: vi.fn(async (fn: any) => fn(db)),
    _raw: { get configRow() { return configRow; }, interactions, auditEvents },
  };
  return db;
}

function setupApp() {
  const db = makeSocialDb();
  const brandSocial = new BrandSocialStore(db);

  const verify = vi.fn(async (token: string) => {
    if (token === 'customer-token') {
      return {
        uid: CUSTOMER_UID,
        email: 'driver@example.com',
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
    throw new HttpError(401, 'UNAUTHORIZED');
  });

  const adminActor: AdminActor = {
    userId: ADMIN_USER_ID,
    firebaseUid: ADMIN_UID,
    email: 'admin@vmotiv.in',
    displayName: 'Admin',
    employeeCode: 'VM-ADM-1',
    designation: 'Administrator',
    status: 'ACTIVE',
    mfaStatus: 'COMPLIANT',
    roles: ['ADMIN'],
    permissions: ['admin.portal.access', 'brand_social.manage'],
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
    brandSocial,
    db,
    revokeTokens: vi.fn().mockResolvedValue(undefined),
  });

  return { app, db };
}

describe('V MOTIV YouTube Channel Integration & Onboarding', () => {
  it('validates YouTube handles and normalizes official channel URLs cleanly', () => {
    expect(isValidYouTubeHandle('@v-motiv-26')).toBe(true);
    expect(isValidYouTubeHandle('v-motiv-26')).toBe(false);
    expect(normalizeYouTubeChannelUrl('https://youtube.com/@v-motiv-26?si=GcMTlUyK5If8zowe')).toBe('https://www.youtube.com/@v-motiv-26');
    expect(extractYouTubeHandleFromUrl('https://www.youtube.com/@v-motiv-26')).toBe('@v-motiv-26');
    expect(normalizeYouTubeChannelUrl('http://youtube.com/@v-motiv-26')).toBeNull();
    expect(normalizeYouTubeChannelUrl('https://evil.example/@v-motiv-26')).toBeNull();
  });

  it('prevents non-admin modification while allowing Admin to configure & unconfigure YouTube settings with audit logging', async () => {
    const { app, db } = setupApp();

    // Customer cannot configure Admin social settings
    const custAttempt = await request(app)
      .put('/api/v2/admin/social-links/youtube')
      .set('Authorization', 'Bearer customer-token')
      .send({ channelHandle: '@hacked', channelUrl: 'https://youtube.com/@hacked' });
    expect(custAttempt.status).toBe(403);

    // Admin updates official channel configuration
    const adminSave = await request(app)
      .put('/api/v2/admin/social-links/youtube')
      .set('Authorization', 'Bearer admin-token')
      .send({
        channelName: 'V MOTIV',
        displayName: 'Official V MOTIV YouTube channel',
        channelHandle: '@v-motiv-26',
        channelUrl: 'https://youtube.com/@v-motiv-26?si=GcMTlUyK5If8zowe',
        profileVisible: true,
        onboardingVisible: true,
        invitationHeading: 'Stay Connected with V MOTIV!',
        invitationDescription: 'Subscribe to our YouTube channel for useful car tips, vehicle updates, buying and selling guidance, and more.',
        ctaLabel: 'Visit Our YouTube Channel',
        frequencyPolicy: 'ONCE_AFTER_SIGNUP',
      });
    expect(adminSave.status).toBe(200);
    expect(adminSave.body.channelHandle).toBe('@v-motiv-26');
    expect(adminSave.body.channelUrl).toBe('https://www.youtube.com/@v-motiv-26');
    expect(db._raw.auditEvents).toHaveLength(1);

    // Public read returns configured official channel
    const pub = await request(app).get('/api/v2/social-links/youtube');
    expect(pub.status).toBe(200);
    expect(pub.body.configured).toBe(true);
    expect(pub.body.channelHandle).toBe('@v-motiv-26');
    expect(pub.body.channelUrl).toBe('https://www.youtube.com/@v-motiv-26');
  });

  it('prompts newly registered customers once, respects dismissal, and never prompts repeat logins', async () => {
    const { app } = setupApp();

    // Existing login (justRegistered=false) does NOT trigger new-user onboarding prompt
    const existingLogin = await request(app)
      .get('/api/v2/me/onboarding/youtube?justRegistered=false')
      .set('Authorization', 'Bearer customer-token');
    expect(existingLogin.status).toBe(200);
    expect(existingLogin.body.shouldShow).toBe(false);

    // Newly registered session triggers prompt once
    const newSignup = await request(app)
      .get('/api/v2/me/onboarding/youtube?justRegistered=true')
      .set('Authorization', 'Bearer customer-token');
    expect(newSignup.status).toBe(200);
    expect(newSignup.body.shouldShow).toBe(true);
    expect(newSignup.body.channel.channelHandle).toBe('@v-motiv-26');

    // Recording SHOWN increments shownCount; dismissing prevents future prompts forever
    await request(app)
      .post('/api/v2/me/onboarding/youtube/event')
      .set('Authorization', 'Bearer customer-token')
      .send({ event: 'SHOWN' });

    const dismissed = await request(app)
      .post('/api/v2/me/onboarding/youtube/event')
      .set('Authorization', 'Bearer customer-token')
      .send({ event: 'DISMISSED' });
    expect(dismissed.body.state).toBe('DISMISSED');

    const afterDismiss = await request(app)
      .get('/api/v2/me/onboarding/youtube?justRegistered=true')
      .set('Authorization', 'Bearer customer-token');
    expect(afterDismiss.body.shouldShow).toBe(false);

    // Reminder frequency helper check
    expect(
      shouldPromptYouTubeOnboarding({
        config: { channelUrl: 'https://www.youtube.com/@v-motiv-26', channelHandle: '@v-motiv-26', onboardingVisible: true, frequencyPolicy: 'ALLOW_ONE_REMINDER' },
        interaction: { state: 'REMIND_LATER', shownCount: 1, remindAfterAt: new Date(Date.now() - 1000) },
        isNewSignupSession: false,
      }),
    ).toBe(true);
  });
});
