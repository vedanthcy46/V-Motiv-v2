import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { createApp } from '../src/app.js';
import { PrismaConnectStore } from '../src/connect-store.js';
import { ConnectSafetyModerationService } from '../src/connect-safety/moderation-service.js';
import { runConnectRetentionSweep } from '../src/connect-safety/retention.js';
import type { AdminStore, AdminActor } from '../src/admin-store.js';

const ownerToken = { uid: 'uid-owner', email: 'owner@vmotiv.in', name: 'Owner', email_verified: true, firebase: { sign_in_provider: 'google.com' } } as unknown as DecodedIdToken;
const visitorToken = { uid: 'uid-visitor', email: 'visitor@vmotiv.in', name: 'Visitor', email_verified: true, firebase: { sign_in_provider: 'google.com' } } as unknown as DecodedIdToken;
const moderatorMfaToken = { uid: 'uid-mod', email: 'mod@vmotiv.in', name: 'Moderator', email_verified: true, firebase: { sign_in_provider: 'google.com', sign_in_second_factor: 'phone' } } as unknown as DecodedIdToken;
const moderatorNoMfaToken = { uid: 'uid-mod', email: 'mod@vmotiv.in', name: 'Moderator', email_verified: true, firebase: { sign_in_provider: 'google.com' } } as unknown as DecodedIdToken;
const seniorReviewerMfaToken = { uid: 'uid-senior', email: 'senior@vmotiv.in', name: 'Senior Reviewer', email_verified: true, firebase: { sign_in_provider: 'google.com', sign_in_second_factor: 'phone' } } as unknown as DecodedIdToken;
const salesStaffMfaToken = { uid: 'uid-sales', email: 'sales@vmotiv.in', name: 'Sales', email_verified: true, firebase: { sign_in_provider: 'google.com', sign_in_second_factor: 'phone' } } as unknown as DecodedIdToken;

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const VISITOR_ID = '22222222-2222-4222-8222-222222222222';
const VEHICLE_ID = '33333333-3333-4333-8333-333333333333';
const MOD_ID = '44444444-4444-4444-8444-444444444444';
const SENIOR_ID = '55555555-5555-4555-8555-555555555555';
const SALES_ID = '66666666-6666-4666-8666-666666666666';

function setupSafetyHarness() {
  const verify = vi.fn().mockImplementation(async (tok: string) => {
    if (tok === 'owner') return ownerToken;
    if (tok === 'visitor') return visitorToken;
    if (tok === 'mod-mfa') return moderatorMfaToken;
    if (tok === 'mod-no-mfa') return moderatorNoMfaToken;
    if (tok === 'senior-mfa') return seniorReviewerMfaToken;
    if (tok === 'sales-mfa') return salesStaffMfaToken;
    throw new Error('auth/invalid-token');
  });

  const tables = {
    users: [
      { id: OWNER_ID, firebaseUid: 'uid-owner', email: 'owner@vmotiv.in', displayName: 'Car Owner' },
      { id: VISITOR_ID, firebaseUid: 'uid-visitor', email: 'visitor@vmotiv.in', displayName: 'Passerby' },
      { id: MOD_ID, firebaseUid: 'uid-mod', email: 'mod@vmotiv.in', displayName: 'Comm Moderator' },
      { id: SENIOR_ID, firebaseUid: 'uid-senior', email: 'senior@vmotiv.in', displayName: 'Senior Safety' },
    ],
    vehicles: [{ id: VEHICLE_ID, userId: OWNER_ID, make: 'Tata', model: 'Nexon', year: 2024, registrationNumber: 'KA01ZZ9999', connectStatus: 'NOT_CONNECTED', isArchived: false }],
    links: [] as any[],
    alerts: [] as any[],
    legacyCalls: [] as any[],
    legacySignals: [] as any[],
    legacyAudit: [] as any[],
    sessions: [] as any[],
    participants: [] as any[],
    messages: [] as any[],
    callRecords: [] as any[],
    recordings: [] as any[],
    events: [] as any[],
    risks: [] as any[],
    blocks: [] as any[],
    reports: [] as any[],
    cases: [] as any[],
    actions: [] as any[],
    safetyAlerts: [] as any[],
    auditLogs: [] as any[],
    webhooks: [] as any[],
    outbox: [] as any[],
  };

  const matchWhere = (row: any, where: any): boolean => {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'AND' && Array.isArray(v)) {
        if (!v.every(sub => matchWhere(row, sub))) return false;
        continue;
      }
      if (k === 'OR' && Array.isArray(v)) {
        if (!v.some(sub => matchWhere(row, sub))) return false;
        continue;
      }
      if (k === 'link' && v && typeof v === 'object') {
        const link = tables.links.find(l => l.id === row.linkId);
        if (!link || !matchWhere(link, v)) return false;
        continue;
      }
      if (k === 'legacyCallRef' && v && typeof v === 'object') {
        const ref = tables.legacyCalls.find(c => c.id === row.legacyCallRefId);
        if (!ref || !matchWhere(ref, v)) return false;
        continue;
      }
      if (k === 'session' && v && typeof v === 'object') {
        const sess = tables.sessions.find(s => s.id === row.communicationSessionId);
        if (!sess || !matchWhere(sess, v)) return false;
        continue;
      }
      if (k === 'moderationCases' && (v as any)?.none) {
        const linked = tables.cases.filter(c => c.communicationSessionId === row.id);
        if (linked.some(c => matchWhere(c, (v as any).none))) return false;
        continue;
      }
      if (k === 'callRecords' && (v as any)?.some) {
        const linked = tables.callRecords.filter(c => c.communicationSessionId === row.id);
        if (!linked.some(c => matchWhere(c, (v as any).some))) return false;
        continue;
      }
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        const cond = v as any;
        if ('in' in cond && !cond.in.includes(row[k])) return false;
        if ('notIn' in cond && cond.notIn.includes(row[k])) return false;
        if ('not' in cond && row[k] === cond.not) return false;
        if ('gte' in cond && new Date(row[k]) < new Date(cond.gte)) return false;
        if ('gt' in cond && new Date(row[k]) <= new Date(cond.gt)) return false;
        if ('lt' in cond && (!row[k] || new Date(row[k]) >= new Date(cond.lt))) return false;
        if ('lte' in cond && (!row[k] || new Date(row[k]) > new Date(cond.lte))) return false;
        if ('contains' in cond && !String(row[k] || '').toLowerCase().includes(String(cond.contains).toLowerCase())) return false;
        continue;
      }
      if (v === null) {
        if (row[k] !== null && row[k] !== undefined) return false;
        continue;
      }
      if (row[k] !== v) return false;
    }
    return true;
  };

  function makeRepo(arr: any[], defaults: (d: any) => any = d => d) {
    return {
      findFirst: vi.fn(async ({ where, include, orderBy }: any = {}) => {
        let matches = arr.filter(r => matchWhere(r, where));
        if (orderBy?.createdAt === 'desc' || orderBy?.startedAt === 'desc') {
          matches = [...matches].sort((a, b) => new Date(b.createdAt || b.startedAt).getTime() - new Date(a.createdAt || a.startedAt).getTime());
        }
        const item = matches[0];
        if (!item) return null;
        return hydrate(item, include);
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const item = arr.find(r => {
          if (where.id) return r.id === where.id;
          if (where.sessionTokenHash) return r.sessionTokenHash === where.sessionTokenHash;
          if (where.qrTokenHash) return r.qrTokenHash === where.qrTokenHash;
          if (where.idempotencyKey) return r.idempotencyKey === where.idempotencyKey;
          if (where.provider_providerEventId) return r.provider === where.provider_providerEventId.provider && r.providerEventId === where.provider_providerEventId.providerEventId;
          return false;
        });
        return item ? hydrate(item, include) : null;
      }),
      findMany: vi.fn(async ({ where, include, take, skip }: any = {}) => {
        const list = arr.filter(r => matchWhere(r, where));
        const sliced = list.slice(skip || 0, take ? (skip || 0) + take : undefined);
        return sliced.map(item => hydrate(item, include));
      }),
      count: vi.fn(async ({ where }: any = {}) => arr.filter(r => matchWhere(r, where)).length),
      create: vi.fn(async ({ data }: any) => {
        if (data.idempotencyKey && arr.some(x => x.idempotencyKey === data.idempotencyKey)) {
          const e: any = new Error('Unique'); e.code = 'P2002'; throw e;
        }
        if (data.provider && data.providerEventId && arr.some(x => x.provider === data.provider && x.providerEventId === data.providerEventId)) {
          const e: any = new Error('Unique'); e.code = 'P2002'; throw e;
        }
        const row = { id: crypto.randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...defaults(data) };
        arr.push(row);
        return { ...row };
      }),
      createMany: vi.fn(async ({ data }: any) => {
        for (const d of data) arr.push({ id: crypto.randomUUID(), createdAt: new Date(), ...defaults(d) });
        return { count: data.length };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = arr.findIndex(r =>
          where.id ? r.id === where.id : where.provider_providerEventId ? r.provider === where.provider_providerEventId.provider && r.providerEventId === where.provider_providerEventId.providerEventId : false
        );
        if (idx === -1) return null;
        arr[idx] = { ...arr[idx], ...data, updatedAt: new Date() };
        return { ...arr[idx] };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        arr.forEach((r, i) => {
          if (matchWhere(r, where)) { arr[i] = { ...r, ...data, updatedAt: new Date() }; count++; }
        });
        return { count };
      }),
    };
  }

  function hydrate(item: any, include: any): any {
    if (!include) return { ...item };
    const out = { ...item };
    if (include.vehicle && item.vehicleId) out.vehicle = tables.vehicles.find(v => v.id === item.vehicleId) || null;
    if (include.link && item.linkId) {
      const l = tables.links.find(x => x.id === item.linkId);
      out.link = l ? { ...l, vehicle: tables.vehicles.find(v => v.id === l.vehicleId) } : null;
    }
    if (include.session && item.communicationSessionId) {
      const s = tables.sessions.find(x => x.id === item.communicationSessionId);
      out.session = s ? hydrate(s, typeof include.session === 'object' ? include.session.include || include.session : undefined) : null;
    }
    if (include.call && item.callSessionId) {
      out.call = tables.callRecords.find(c => c.id === item.callSessionId) || null;
    }
    if (include.recordings) {
      out.recordings = tables.recordings.filter(r => r.callSessionId === item.id && !r.deletedAt);
    }
    if (include.participants) out.participants = tables.participants.filter(p => p.communicationSessionId === item.id);
    if (include.events) out.events = tables.events.filter(e => e.communicationSessionId === item.id);
    if (include.callRecords) {
      out.callRecords = tables.callRecords
        .filter(c => c.communicationSessionId === item.id)
        .map(c => ({ ...c, recordings: tables.recordings.filter(r => r.callSessionId === c.id && !r.deletedAt) }));
    }
    if (include.riskAssessments) out.riskAssessments = tables.risks.filter(r => r.communicationSessionId === item.id);
    if (include.reports) out.reports = tables.reports.filter(r => r.moderationCaseId === item.id);
    if (include.alerts) out.alerts = tables.safetyAlerts.filter(a => a.moderationCaseId === item.id);
    if (include.actions) {
      out.actions = tables.actions
        .filter(a => a.moderationCaseId === item.id)
        .map(a => ({ ...a, employee: { userId: a.employeeId, employeeCode: 'MOD-01', user: { displayName: 'Moderator', email: 'mod@vmotiv.in' } } }));
    }
    if (include._count) {
      out._count = {
        reports: tables.reports.filter(r => r.moderationCaseId === item.id).length,
        actions: tables.actions.filter(a => a.moderationCaseId === item.id).length,
        alerts: tables.safetyAlerts.filter(a => a.moderationCaseId === item.id).length,
      };
    }
    return out;
  }

  const mockDb: any = {
    employee: makeRepo([]),
    user: makeRepo(tables.users),
    customerVehicle: makeRepo(tables.vehicles),
    customerGarageConnectLink: makeRepo(tables.links),
    connectNotificationReference: makeRepo(tables.alerts, d => ({ isRead: false, ...d })),
    connectCallSessionReference: makeRepo(tables.legacyCalls),
    connectCallSignal: makeRepo(tables.legacySignals),
    connectIntegrationAuditEvent: makeRepo(tables.legacyAudit),
    communicationSession: makeRepo(tables.sessions, d => ({ riskScore: 0, riskLevel: 'LOW', verificationRequired: false, legalHold: false, ...d })),
    communicationParticipant: makeRepo(tables.participants),
    communicationMessage: makeRepo(tables.messages, d => ({ deletedAt: null, legalHold: false, ...d })),
    communicationCallRecord: makeRepo(tables.callRecords, d => ({ recordingConsentStatus: 'NOT_REQUESTED', visitorRecordingConsent: 'NOT_REQUESTED', ownerRecordingConsent: 'NOT_REQUESTED', ...d })),
    callRecording: makeRepo(tables.recordings, d => ({ deletedAt: null, legalHold: false, accessClassification: 'RESTRICTED_SAFETY_REVIEW', ...d })),
    communicationEvent: makeRepo(tables.events, d => ({ timestamp: new Date(), ...d })),
    communicationRiskAssessment: makeRepo(tables.risks, d => ({ isFalsePositive: false, ...d })),
    communicationBlock: makeRepo(tables.blocks, d => ({ active: true, scope: 'RELATIONSHIP', ...d })),
    abuseReport: makeRepo(tables.reports, d => ({ status: 'OPEN', legalHold: true, ...d })),
    moderationCase: makeRepo(tables.cases, d => ({ status: 'NEW', legalHold: true, ...d })),
    moderationAction: makeRepo(tables.actions),
    safetyAlert: makeRepo(tables.safetyAlerts, d => ({ reviewStatus: 'NEW', isEscalated: false, ...d })),
    communicationAuditLog: makeRepo(tables.auditLogs, d => ({ timestamp: new Date(), ...d })),
    communicationWebhookEvent: makeRepo(tables.webhooks),
    domainOutboxEvent: makeRepo(tables.outbox),
    $transaction: vi.fn(async (cb: any) => cb(mockDb)),
  };

  const mockAdmin: Pick<AdminStore, 'actor'> = {
    actor: vi.fn(async (uid: string): Promise<AdminActor> => {
      if (uid === 'uid-mod') {
        return {
          userId: MOD_ID,
          firebaseUid: uid,
          email: 'mod@vmotiv.in',
          displayName: 'Comm Moderator',
          employeeCode: 'MOD-01',
          designation: 'Moderator',
          status: 'ACTIVE',
          mfaStatus: 'COMPLIANT',
          roles: ['COMMUNICATION_MODERATOR'],
          permissions: ['admin.portal.access', 'connect.safety.dashboard', 'connect.session.read', 'connect.message.read', 'connect.case.read', 'connect.case.manage', 'connect.audit.read'],
          branches: [],
        };
      }
      if (uid === 'uid-senior') {
        return {
          userId: SENIOR_ID,
          firebaseUid: uid,
          email: 'senior@vmotiv.in',
          displayName: 'Senior Safety',
          employeeCode: 'SEN-01',
          designation: 'Senior Safety Reviewer',
          status: 'ACTIVE',
          mfaStatus: 'COMPLIANT',
          roles: ['SENIOR_SAFETY_REVIEWER'],
          permissions: ['admin.portal.access', 'connect.safety.dashboard', 'connect.session.read', 'connect.message.read', 'connect.recording.read', 'connect.case.read', 'connect.case.manage', 'connect.case.escalate', 'connect.audit.read', 'connect.policy.manage'],
          branches: [],
        };
      }
      return {
        userId: SALES_ID,
        firebaseUid: uid,
        email: 'sales@vmotiv.in',
        displayName: 'Sales Rep',
        employeeCode: 'SLS-01',
        designation: 'Sales Executive',
        status: 'ACTIVE',
        mfaStatus: 'COMPLIANT',
        roles: ['SALES_EXECUTIVE'],
        permissions: ['admin.portal.access'],
        branches: [],
      };
    }),
  };

  const notifications = { dispatchDomainEvent: vi.fn().mockResolvedValue(undefined), drainPushTickets: vi.fn().mockResolvedValue(0) };
  const connectStore = new PrismaConnectStore(mockDb, notifications as any, async () => ({
    secureUrl: 'https://res.cloudinary.com/vmotiv/image/upload/connect/qr.png',
    publicId: 'vmotiv/connect-stickers/test',
  }));
  const connectSafety = new ConnectSafetyModerationService(mockDb);

  const app = createApp({
    verify,
    store: {} as any,
    webOrigin: 'http://localhost:3000',
    adminWebOrigin: 'http://localhost:3100',
    admin: mockAdmin as AdminStore,
    connect: connectStore,
    connectSafety,
    db: mockDb,
    revokeTokens: vi.fn().mockResolvedValue(undefined),
  });

  return { app, mockDb, tables };
}

describe('V MOTIV Connect Safety — Full API Gateway, Recording Consent, Moderation & Security Tests', () => {
  it('Chat Pipeline: encrypts normal messages, blocks threats, warns scams, enforces session token & immediate block', async () => {
    const { app, tables } = setupSafetyHarness();
    const issue = await request(app).post(`/api/v2/customer/garage/${VEHICLE_ID}/connect/issue`).set('Authorization', 'Bearer owner').send({});
    const qrToken = issue.body.stickerUrl.split('/').pop();

    // 1. Start accountable guest chat session
    const chatReq = await request(app).post(`/api/v2/public/connect/${qrToken}/call-requests`).send({ consentGiven: true, mode: 'CHAT' });
    expect(chatReq.status).toBe(201);
    expect(chatReq.body.sessionReference).toMatch(/^VMC-/);
    expect(chatReq.body.guestSessionToken).toBeTruthy();

    const guestToken = chatReq.body.guestSessionToken;
    const callSessionId = chatReq.body.callSessionId;

    // 2. Normal message succeeds & is stored encrypted at rest
    const okMsg = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/calls/${callSessionId}/signals`)
      .set('x-connect-session-token', guestToken)
      .send({ kind: 'CHAT', payload: { text: 'Hello, please move your car near Gate 2.' } });
    expect(okMsg.status).toBe(201);
    expect(tables.messages).toHaveLength(1);
    expect(tables.messages[0].encryptedContent).toMatch(/^v1:/);
    expect(tables.messages[0].encryptedContent).not.toContain('Gate 2');

    // 3. Forged / mismatched session token is rejected (403)
    const badTokenMsg = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/calls/${callSessionId}/signals`)
      .set('x-connect-session-token', 'forged-token-123')
      .send({ kind: 'CHAT', payload: { text: 'Hi' } });
    expect(badTokenMsg.status).toBe(403);
    expect(badTokenMsg.body.code).toBe('SESSION_TOKEN_MISMATCH');

    // 4. Fraud / OTP message succeeds with warning banner + flagged risk
    const scamMsg = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/calls/${callSessionId}/signals`)
      .set('x-connect-session-token', guestToken)
      .send({ kind: 'CHAT', payload: { text: 'Share otp right now for V MOTIV verification fee' } });
    expect(scamMsg.status).toBe(201);
    expect(scamMsg.body.safety.warningBanner).toContain('OTP');
    expect(tables.cases.length).toBeGreaterThanOrEqual(1);

    // 5. Threatening message is BLOCKED (403) and logged (never silently discarded!)
    const threatMsg = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/calls/${callSessionId}/signals`)
      .set('x-connect-session-token', guestToken)
      .send({ kind: 'CHAT', payload: { text: 'Bahar nikal jaan se maar dalunga' } });
    expect(threatMsg.status).toBe(403);
    expect(threatMsg.body.code).toBe('MESSAGE_BLOCKED_SAFETY_POLICY');
    expect(tables.messages.some(m => m.deliveryStatus === 'BLOCKED')).toBe(true);

    // 6. Owner blocks participant immediately
    const blk = await request(app)
      .post('/api/v2/customer/connect/blocks')
      .set('Authorization', 'Bearer owner')
      .send({ callSessionId, reason: 'Threatening caller' });
    expect(blk.status).toBe(201);
    expect(blk.body.blocked).toBe(true);

    // 7a. Reusing the blocked session token fails with 403 COMMUNICATION_SESSION_BLOCKED
    const sameSessionRetry = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/call-requests`)
      .set('x-connect-session-token', guestToken)
      .send({ consentGiven: true, mode: 'VOICE' });
    expect(sameSessionRetry.status).toBe(403);
    expect(sameSessionRetry.body.code).toBe('COMMUNICATION_SESSION_BLOCKED');

    // 7b. Sending a chat message on the blocked/terminated session is rejected immediately (409 CONNECT_CALL_CLOSED)
    const blockedChat = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/calls/${callSessionId}/signals`)
      .set('x-connect-session-token', guestToken)
      .send({ kind: 'CHAT', payload: { text: 'hello again' } });
    expect(blockedChat.status).toBe(409);
    expect(blockedChat.body.code).toBe('CONNECT_CALL_CLOSED');

    // 7c. Opening a brand-new unauthenticated session from the same IP/UA triggers block-evasion risk assessment
    // while honoring the shared-IP safeguard (flags verificationRequired instead of silent IP hard-ban).
    const evasionAttempt = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/call-requests`)
      .send({ consentGiven: true, mode: 'VOICE' });
    expect(evasionAttempt.status).toBe(201);
    expect(evasionAttempt.body.verificationRequired).toBe(true);
    // Close that pending call so subsequent authenticated user call creates its own call session
    const declineEvasionRes = await request(app)
      .post(`/api/v2/customer/connect/calls/${evasionAttempt.body.callSessionId}/respond`)
      .set('Authorization', 'Bearer owner')
      .send({ decision: 'DECLINE' });
    expect(declineEvasionRes.status).toBe(200);

    // 7d. Authenticated blocked user attempting a new session is refused with 403 PARTICIPANT_BLOCKED
    const authUserCall = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/call-requests`)
      .set('Authorization', 'Bearer visitor')
      .send({ consentGiven: true, mode: 'VOICE' });
    expect(authUserCall.status).toBe(201);
    const blkUser = await request(app)
      .post('/api/v2/customer/connect/blocks')
      .set('Authorization', 'Bearer owner')
      .send({ callSessionId: authUserCall.body.callSessionId, reason: 'Blocking authenticated spammer' });
    expect(blkUser.status).toBe(201);
    const blockedAuthRetry = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/call-requests`)
      .set('Authorization', 'Bearer visitor')
      .send({ consentGiven: true, mode: 'VOICE' });
    expect(blockedAuthRetry.status).toBe(403);
    expect(blockedAuthRetry.body.code).toBe('PARTICIPANT_BLOCKED');
  });

  it('Call Lifecycle, Webhook Security, Recording Consent Gate & Authorized Review Workflow', async () => {
    const { app, mockDb, tables } = setupSafetyHarness();
    const issue = await request(app).post(`/api/v2/customer/garage/${VEHICLE_ID}/connect/issue`).set('Authorization', 'Bearer owner').send({});
    const qrToken = issue.body.stickerUrl.split('/').pop();

    // 1. Visitor initiates masked voice call with recording consent GRANTED
    const call = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/call-requests`)
      .send({ consentGiven: true, mode: 'VOICE', recordingRequested: true, visitorRecordingConsent: 'GRANTED' });
    expect(call.status).toBe(201);
    const callSessionId = call.body.callSessionId;
    const guestToken = call.body.guestSessionToken;

    expect(tables.events.some(e => e.eventType === 'CALL_REQUESTED')).toBe(true);
    expect(tables.events.some(e => e.eventType === 'CALL_RINGING')).toBe(true);

    // 2. Webhook recording rejected while owner consent is DENIED/PENDING
    process.env.CONNECT_RECORDING_ENABLED = 'true';
    process.env.CONNECT_WEBHOOK_SECRET = 'wh_sec_test';

    const whPayload1 = {
      provider: 'EXOTEL_MASKED',
      providerEventId: 'evt-rec-1',
      eventType: 'RECORDING_AVAILABLE',
      callSessionId,
      recordingRef: 's3://private-vault/call-1.ogg',
    };
    const sig1 = crypto.createHmac('sha256', 'wh_sec_test').update(JSON.stringify(whPayload1)).digest('hex');

    // Forged signature rejected
    expect((await request(app).post('/api/v2/webhooks/connect').set('x-connect-signature', 'bad').send(whPayload1)).status).toBe(400);

    // Denied/Pending consent rejects recording storage
    await request(app)
      .post(`/api/v2/customer/connect/calls/${callSessionId}/recording-consent`)
      .set('Authorization', 'Bearer owner')
      .send({ decision: 'DENIED' });

    const whDenied = await request(app).post('/api/v2/webhooks/connect').set('x-connect-signature', sig1).send(whPayload1);
    expect(whDenied.status).toBe(200);
    expect(whDenied.body.recordingAccepted).toBe(false);
    expect(tables.recordings).toHaveLength(0);

    // 3. Owner & visitor BOTH grant recording consent -> recording accepted
    await request(app)
      .post(`/api/v2/public/connect/${qrToken}/calls/${callSessionId}/recording-consent`)
      .set('x-connect-session-token', guestToken)
      .send({ decision: 'GRANTED' });
    await request(app)
      .post(`/api/v2/customer/connect/calls/${callSessionId}/recording-consent`)
      .set('Authorization', 'Bearer owner')
      .send({ decision: 'GRANTED' });

    const whPayload2 = { ...whPayload1, providerEventId: 'evt-rec-2' };
    const sig2 = crypto.createHmac('sha256', 'wh_sec_test').update(JSON.stringify(whPayload2)).digest('hex');
    const whGranted = await request(app).post('/api/v2/webhooks/connect').set('x-connect-signature', sig2).send(whPayload2);
    expect(whGranted.status).toBe(200);
    expect(tables.recordings).toHaveLength(1);
    expect(tables.recordings[0].secureStorageReference).toMatch(/^v1:/);

    // Duplicate webhook is idempotent
    const whDup = await request(app).post('/api/v2/webhooks/connect').set('x-connect-signature', sig2).send(whPayload2);
    expect(whDup.status).toBe(200);
    expect(whDup.body.deduplicated).toBe(true);
    expect(tables.recordings).toHaveLength(1);

    // 4. Visitor reports owner/incident -> creates AbuseReport + ModerationCase
    const rep = await request(app)
      .post(`/api/v2/public/connect/${qrToken}/reports`)
      .set('x-connect-session-token', guestToken)
      .send({ callSessionId, category: 'FRAUD_OR_SCAM', description: 'Caller demanded UPI deposit' });
    expect(rep.status).toBe(201);
    expect(rep.body.caseNumber).toMatch(/^SAF-/);
    const caseId = tables.cases[0].id;
    const recordingId = tables.recordings[0].id;

    // 5. Security & RBAC checks on Admin Safety endpoints
    // Unauthenticated
    expect((await request(app).get('/api/v2/admin/connect-safety/overview')).status).toBe(401);
    // Moderator without MFA -> 403 ADMIN_MFA_REQUIRED
    expect((await request(app).get('/api/v2/admin/connect-safety/overview').set('Authorization', 'Bearer mod-no-mfa')).status).toBe(403);
    // Sales employee -> 403 PERMISSION_DENIED
    expect((await request(app).get('/api/v2/admin/connect-safety/overview').set('Authorization', 'Bearer sales-mfa')).status).toBe(403);
    // Moderator lacks connect.recording.read -> 403
    expect(
      (
        await request(app)
          .post(`/api/v2/admin/connect-safety/recordings/${recordingId}/access`)
          .set('Authorization', 'Bearer mod-mfa')
          .send({ reason: 'Trying unauthorized audio access' })
      ).status,
    ).toBe(403);
    // Moderator lacks connect.case.escalate -> cannot suspend session
    expect(
      (
        await request(app)
          .post(`/api/v2/admin/connect-safety/cases/${caseId}/actions`)
          .set('Authorization', 'Bearer mod-mfa')
          .send({ actionType: 'SESSION_SUSPENDED', reason: 'Moderator escalation attempt' })
      ).status,
    ).toBe(403);

    // 6. Senior Safety Reviewer accesses consented recording via signed token + resolves false positive & verifies audit log
    const recAccess = await request(app)
      .post(`/api/v2/admin/connect-safety/recordings/${recordingId}/access`)
      .set('Authorization', 'Bearer senior-mfa')
      .send({ reason: 'Investigating FRAUD_OR_SCAM report with dual consent' });
    expect(recAccess.status).toBe(200);
    expect(recAccess.body.signedToken).toBeTruthy();

    const recResolved = await request(app)
      .get(`/api/v2/admin/connect-safety/recordings/${recordingId}/resolve?token=${encodeURIComponent(recAccess.body.signedToken)}`)
      .set('Authorization', 'Bearer senior-mfa');
    expect(recResolved.status).toBe(200);
    expect(recResolved.body.storageReference).toBe('s3://private-vault/call-1.ogg');

    // Audit log recorded viewing
    const auditLogs = await request(app)
      .get('/api/v2/admin/connect-safety/audit-logs')
      .set('Authorization', 'Bearer senior-mfa');
    expect(auditLogs.status).toBe(200);
    expect(auditLogs.body.items.some((l: any) => l.action === 'RECORDING_ACCESSED')).toBe(true);

    // Moderator marks false positive -> softens/resets score
    const fpRes = await request(app)
      .post(`/api/v2/admin/connect-safety/cases/${caseId}/actions`)
      .set('Authorization', 'Bearer mod-mfa')
      .send({ actionType: 'MARKED_FALSE_POSITIVE', reason: 'Verified benign misunderstanding by reviewer' });
    expect(fpRes.status).toBe(201);
    expect(fpRes.body.case.status).toBe('FALSE_POSITIVE');

    // Retention sweep skips legalHold=true records & purges expired non-held ones
    tables.sessions.push(
      { id: 'expired-sess', legalHold: false, status: 'ENDED', createdAt: new Date(Date.now() - 86_400_000 * 40), expiresAt: new Date(Date.now() - 86_400_000 * 39) },
      { id: 'held-sess', legalHold: true, status: 'SUSPENDED', createdAt: new Date(Date.now() - 86_400_000 * 40), expiresAt: new Date(Date.now() - 86_400_000 * 39) },
    );
    tables.messages.push(
      {
        id: 'old-expired-msg',
        communicationSessionId: 'expired-sess',
        deletedAt: null,
        legalHold: false,
        retentionExpiresAt: new Date(Date.now() - 86_400_000),
        encryptedContent: 'v1:old',
      },
      {
        id: 'held-expired-msg',
        communicationSessionId: 'held-sess',
        deletedAt: null,
        legalHold: true,
        retentionExpiresAt: new Date(Date.now() - 86_400_000),
        encryptedContent: 'v1:keep-evidence',
      },
    );
    const retentionRes = await runConnectRetentionSweep(mockDb);
    expect(retentionRes.expiredMessagesRedacted).toBe(1);
    expect(tables.messages.find(m => m.id === 'old-expired-msg')?.encryptedContent).toBe('[PURGED_BY_RETENTION_POLICY]');
    expect(tables.messages.find(m => m.id === 'held-expired-msg')?.encryptedContent).toBe('v1:keep-evidence');

    delete process.env.CONNECT_RECORDING_ENABLED;
    delete process.env.CONNECT_WEBHOOK_SECRET;
  });

  it('Audited message view, moderation reason requirement, repeated declined calls & multi-vehicle scan bursts', async () => {
    const VEHICLE_2 = '77777777-7777-4777-8777-777777777777';
    const VEHICLE_3 = '88888888-8888-4888-8888-888888888888';
    const VEHICLE_4 = '99999999-9999-4999-8999-999999999999';
    const VEHICLE_5 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const { app, tables } = setupSafetyHarness();
    for (const vid of [VEHICLE_2, VEHICLE_3, VEHICLE_4, VEHICLE_5]) {
      tables.vehicles.push({ id: vid, userId: OWNER_ID, make: 'Hyundai', model: 'i20', year: 2023, registrationNumber: `KA01${vid.slice(0, 4)}`, connectStatus: 'NOT_CONNECTED', isArchived: false });
    }

    // Issue QR stickers for multiple vehicles
    const tokens: string[] = [];
    for (const vid of [VEHICLE_ID, VEHICLE_2, VEHICLE_3, VEHICLE_4, VEHICLE_5]) {
      const issue = await request(app).post(`/api/v2/customer/garage/${vid}/connect/issue`).set('Authorization', 'Bearer owner').send({});
      tokens.push(issue.body.stickerUrl.split('/').pop());
    }

    // 1. Authenticated user chats & moderator audits plaintext view with mandatory reason
    const chatReq = await request(app)
      .post(`/api/v2/public/connect/${tokens[0]}/call-requests`)
      .set('Authorization', 'Bearer visitor')
      .send({ consentGiven: true, mode: 'CHAT' });
    const callSessionId = chatReq.body.callSessionId;
    await request(app)
      .post(`/api/v2/public/connect/${tokens[0]}/calls/${callSessionId}/signals`)
      .set('Authorization', 'Bearer visitor')
      .send({ kind: 'CHAT', payload: { text: 'Sensitive message about parking near pillar B3' } });

    const msgId = tables.messages[0].id;
    // Empty/short reason rejected
    expect(
      (await request(app).post(`/api/v2/admin/connect-safety/messages/${msgId}/view`).set('Authorization', 'Bearer mod-mfa').send({ reason: 'ok' })).status,
    ).toBe(400);

    // Valid reason decrypts message & writes immutable MESSAGE_CONTENT_VIEWED audit log
    const msgView = await request(app)
      .post(`/api/v2/admin/connect-safety/messages/${msgId}/view`)
      .set('Authorization', 'Bearer mod-mfa')
      .send({ reason: 'Reviewing customer harassment escalation ticket' });
    expect(msgView.status).toBe(200);
    expect(msgView.body.content).toContain('pillar B3');
    expect(tables.auditLogs.some(l => l.action === 'MESSAGE_CONTENT_VIEWED' && l.resourceId === msgId)).toBe(true);

    // 2. Repeated declined/missed calls from visitor trigger REPEATED_REJECTED_CALLS risk
    for (let i = 0; i < 3; i++) {
      const c = await request(app)
        .post(`/api/v2/public/connect/${tokens[0]}/call-requests`)
        .set('Authorization', 'Bearer visitor')
        .send({ consentGiven: true, mode: 'VOICE' });
      expect(c.status).toBe(201);
      const dec = await request(app)
        .post(`/api/v2/customer/connect/calls/${c.body.callSessionId}/respond`)
        .set('Authorization', 'Bearer owner')
        .send({ decision: 'DECLINE' });
      expect(dec.status).toBe(200);
    }

    // 3. Multi-vehicle scan burst across 5 vehicles flags suspicious QR sweep & escalates combined abuse into SafetyAlert
    for (const tok of tokens) {
      await request(app)
        .post(`/api/v2/public/connect/${tok}/call-requests`)
        .set('Authorization', 'Bearer visitor')
        .send({ consentGiven: true, mode: 'VOICE' });
    }
    // Report the persistent multi-vehicle caller to verify immediate alert/case workflow alongside risk assessments
    await request(app)
      .post(`/api/v2/public/connect/${tokens[1]}/reports`)
      .set('Authorization', 'Bearer visitor')
      .send({ vehicleId: VEHICLE_2, category: 'HARASSMENT', description: 'Scanning and calling multiple vehicles repeatedly' });

    expect(tables.risks.some(r => JSON.stringify(r.detectionReasons).includes('REPEATED_REJECTED_CALLS'))).toBe(true);
    expect(tables.risks.some(r => String(r.riskCategory) === 'MULTI_VEHICLE_SPAM' || JSON.stringify(r.detectionReasons).includes('MULTI_VEHICLE'))).toBe(true);
    expect(tables.safetyAlerts.length).toBeGreaterThanOrEqual(1);

    // 4. False-positive resolution without valid reason is rejected (400)
    const caseId = tables.cases[0]?.id;
    if (caseId) {
      expect(
        (await request(app).post(`/api/v2/admin/connect-safety/cases/${caseId}/actions`).set('Authorization', 'Bearer mod-mfa').send({ actionType: 'MARKED_FALSE_POSITIVE', reason: 'no' })).status,
      ).toBe(400);
    }
  });
});
