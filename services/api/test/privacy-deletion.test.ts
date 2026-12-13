import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { createApp } from '../src/app.js';
import { PrismaCustomerStore } from '../src/customer-store.js';
import { PrismaAdminStore, type AdminActor } from '../src/admin-store.js';
import { PrismaIdentityStore } from '../src/identity-store.js';

const customerToken = {
  uid: 'uid-del-cust',
  email: 'Priya.Sharma@example.com',
  name: 'Priya Sharma',
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' },
} as unknown as DecodedIdToken;

const adminToken = {
  uid: 'uid-super-admin',
  email: 'admin@vmotiv.in',
  name: 'Super Admin',
  email_verified: true,
  firebase: { sign_in_provider: 'google.com', sign_in_second_factor: 'phone' },
} as unknown as DecodedIdToken;

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';

function setupPrivacyHarness() {
  const verify = vi.fn().mockImplementation(async (tok: string) => {
    if (tok === 'customer') return customerToken;
    if (tok === 'admin') return adminToken;
    throw new Error('auth/invalid-token');
  });

  const users: any[] = [
    {
      id: CUSTOMER_ID,
      firebaseUid: 'uid-del-cust',
      email: 'priya.sharma@example.com',
      displayName: 'Priya Sharma',
      phone: '+919880012345',
      preferredCity: 'Bengaluru',
      status: 'ACTIVE',
      marketingConsent: true,
    },
  ];
  const employees: any[] = [
    {
      userId: ADMIN_ID,
      active: true,
      status: 'ACTIVE',
      mfaStatus: 'COMPLIANT',
      employeeCode: 'ADM-01',
      designation: 'Super Admin',
      permissions: [],
      user: { firebaseUid: 'uid-super-admin', email: 'admin@vmotiv.in', displayName: 'Super Admin', status: 'ACTIVE' },
      roleAssignments: [{ role: { key: 'SUPER_ADMIN', permissions: [{ permission: { key: 'admin.portal.access' } }, { permission: { key: 'privacy.request.manage' } }] } }],
      branchAssignments: [],
    },
  ];

  const tables = {
    privacyRequests: [] as any[],
    addresses: [{ id: 'addr-1', userId: CUSTOMER_ID, label: 'Home' }],
    wishlist: [{ id: 'w-1', userId: CUSTOMER_ID }],
    searches: [{ id: 's-1', userId: CUSTOMER_ID }],
    pushDevices: [{ id: 'pd-1', userId: CUSTOMER_ID }],
    notifPrefs: [{ id: 'np-1', userId: CUSTOMER_ID }],
    notifications: [{ id: 'n-1', userId: CUSTOMER_ID }],
    connectLinks: [{ id: 'lnk-1', userId: CUSTOMER_ID, status: 'ACTIVE' }],
    connectAlerts: [{ id: 'ca-1', userId: CUSTOMER_ID, messagePreview: 'Call me at 9880012345', photoUrls: ['https://example.com/p.jpg'] }],
    vehicles: [{ id: 'veh-1', userId: CUSTOMER_ID, registrationNumber: 'KA01AB1234', vin: 'VIN123', notes: 'My car', isArchived: false, connectStatus: 'CONNECTED' }],
    invoices: [{ id: 'inv-1', customerId: CUSTOMER_ID }],
    services: [{ id: 'srv-1', customerId: CUSTOMER_ID, status: 'COMPLETED' }],
    rentals: [{ id: 'rnt-1', customerId: CUSTOMER_ID, status: 'TRIP_ACTIVE' }],
    supportCases: [{ id: 'sup-1', userId: CUSTOMER_ID }],
    auditEvents: [] as any[],
  };

  const makeSimpleRepo = (arr: any[], ownerField = 'userId') => ({
    count: vi.fn(async ({ where }: any = {}) =>
      arr.filter(r => {
        if (where?.[ownerField] && r[ownerField] !== where[ownerField]) return false;
        if (where?.status?.in && !where.status.in.includes(r.status)) return false;
        if (where?.status?.notIn && where.status.notIn.includes(r.status)) return false;
        return true;
      }).length,
    ),
    deleteMany: vi.fn(async ({ where }: any) => {
      let count = 0;
      for (let i = arr.length - 1; i >= 0; i--) {
        if (!where?.[ownerField] || arr[i][ownerField] === where[ownerField]) {
          arr.splice(i, 1);
          count++;
        }
      }
      return { count };
    }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const item of arr) {
        const matchOwner = !where?.[ownerField] || item[ownerField] === where[ownerField];
        const matchStatus = !where?.status?.in || where.status.in.includes(item.status);
        if (matchOwner && matchStatus) {
          Object.assign(item, data);
          count++;
        }
      }
      return { count };
    }),
  });

  const db: any = {
    user: {
      findFirst: vi.fn(async ({ where }: any) => users.find(u => (!where.firebaseUid || u.firebaseUid === where.firebaseUid) && (!where.id || u.id === where.id)) || null),
      findUnique: vi.fn(async ({ where }: any) => {
        const u = users.find(x => x.id === where.id || x.firebaseUid === where.firebaseUid);
        return u ? { ...u, employee: null } : null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const u = users.find(x => x.id === where.id || x.firebaseUid === where.firebaseUid);
        if (u) Object.assign(u, data);
        return u;
      }),
    },
    employee: {
      findFirst: vi.fn(async ({ where }: any) => employees.find(e => e.user.firebaseUid === where?.user?.firebaseUid) || null),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    privacyRequest: {
      findFirst: vi.fn(async ({ where }: any) =>
        tables.privacyRequests.find(
          p => p.userId === where.userId && (!where.requestType || p.requestType === where.requestType) && (!where.status?.in || where.status.in.includes(p.status)),
        ) || null,
      ),
      findUnique: vi.fn(async ({ where }: any) => {
        const p = tables.privacyRequests.find(x => x.id === where.id);
        if (!p) return null;
        const u = users.find(x => x.id === p.userId);
        return { ...p, user: { ...u, employee: null } };
      }),
      findMany: vi.fn(async ({ where }: any = {}) =>
        tables.privacyRequests
          .filter(p => (!where?.userId || p.userId === where.userId) && (!where?.status || p.status === where.status))
          .map(p => ({ ...p, user: users.find(u => u.id === p.userId) })),
      ),
      count: vi.fn(async ({ where }: any = {}) =>
        tables.privacyRequests.filter(p => (!where?.status || p.status === where.status)).length,
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: crypto.randomUUID(), createdAt: new Date(), updatedAt: new Date(), resolution: null, resolvedAt: null, resolvedById: null, ...data };
        tables.privacyRequests.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = tables.privacyRequests.find(x => x.id === where.id);
        if (row) Object.assign(row, data, { updatedAt: new Date() });
        return row;
      }),
    },
    customerAddress: makeSimpleRepo(tables.addresses),
    wishlistItem: makeSimpleRepo(tables.wishlist),
    savedSearch: makeSimpleRepo(tables.searches),
    pushDevice: makeSimpleRepo(tables.pushDevices),
    notificationPreference: makeSimpleRepo(tables.notifPrefs),
    notification: makeSimpleRepo(tables.notifications),
    customerGarageConnectLink: makeSimpleRepo(tables.connectLinks),
    connectNotificationReference: makeSimpleRepo(tables.connectAlerts),
    customerVehicle: makeSimpleRepo(tables.vehicles),
    invoiceDocument: makeSimpleRepo(tables.invoices, 'customerId'),
    serviceRequest: makeSimpleRepo(tables.services, 'customerId'),
    rentalBooking: makeSimpleRepo(tables.rentals, 'customerId'),
    supportCase: makeSimpleRepo(tables.supportCases),
    auditEvent: { create: vi.fn(async ({ data }: any) => { const r = { id: crypto.randomUUID(), ...data }; tables.auditEvents.push(r); return r; }) },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(async (cb: any) => cb(db)),
  };

  const identityStore = new PrismaIdentityStore(db);
  const customerStore = new PrismaCustomerStore(db);
  const adminStore = new PrismaAdminStore(db);
  const revokeTokens = vi.fn().mockResolvedValue(undefined);

  const app = createApp({
    verify,
    store: identityStore,
    customer: customerStore,
    admin: adminStore,
    webOrigin: 'http://localhost:3000',
    adminWebOrigin: 'http://localhost:3100',
    revokeTokens,
    db,
  });

  return { app, db, users, tables, revokeTokens };
}

describe('Customer Data Deletion Request & Admin Execution Workflow', () => {
  it('exposes deletion scope, enforces active blockers, and executes full anonymization & revocation on admin approval', async () => {
    const { app, users, tables, revokeTokens } = setupPrivacyHarness();

    // 1. Deletion scope policy clearly lists what is deleted vs retained
    const scopeRes = await request(app).get('/api/v2/me/privacy-requests/deletion-scope');
    expect(scopeRes.status).toBe(200);
    expect(scopeRes.body.willDelete.length).toBeGreaterThanOrEqual(4);
    expect(scopeRes.body.willRetain.length).toBeGreaterThanOrEqual(2);

    // 2. Customer submits ACCOUNT_DELETION request & cannot submit duplicate while open
    const createRes = await request(app)
      .post('/api/v2/me/privacy-requests')
      .set('Authorization', 'Bearer customer')
      .send({ requestType: 'ACCOUNT_DELETION', reason: 'Sold my vehicle' });
    expect(createRes.status).toBe(201);
    expect(createRes.body.status).toBe('REQUESTED');
    expect(createRes.body.scope.willDelete.length).toBeGreaterThanOrEqual(4);

    const dupRes = await request(app)
      .post('/api/v2/me/privacy-requests')
      .set('Authorization', 'Bearer customer')
      .send({ requestType: 'ACCOUNT_DELETION' });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('PRIVACY_REQUEST_ALREADY_OPEN');

    // Customer can list their own privacy requests
    const listRes = await request(app).get('/api/v2/me/privacy-requests').set('Authorization', 'Bearer customer');
    expect(listRes.status).toBe(200);
    expect(listRes.body).toHaveLength(1);
    const reqId = listRes.body[0].id;

    // 3. Admin views exact impact breakdown & blocker (active TRIP_ACTIVE rental)
    const impactBlocked = await request(app)
      .get(`/api/v2/admin/support/privacy-requests/${reqId}/impact`)
      .set('Authorization', 'Bearer admin');
    expect(impactBlocked.status).toBe(200);
    expect(impactBlocked.body.canApproveDeletion).toBe(false);
    expect(impactBlocked.body.blockers.some((b: any) => b.code === 'ACTIVE_RENTALS')).toBe(true);
    expect(impactBlocked.body.countsToDelete.addresses).toBe(1);
    expect(impactBlocked.body.countsToDelete.connectQrLinks).toBe(1);
    expect(impactBlocked.body.countsRetained.invoices).toBe(1);

    // Attempting approval while active rental exists is blocked (409)
    const refusedApprove = await request(app)
      .patch(`/api/v2/admin/support/privacy-requests/${reqId}`)
      .set('Authorization', 'Bearer admin')
      .send({ status: 'APPROVED', resolution: 'Approving request' });
    expect(refusedApprove.status).toBe(409);
    expect(refusedApprove.body.code).toBe('ACTIVE_RENTALS');

    // 4. Rental completes -> Admin approves & executes deletion
    tables.rentals[0].status = 'SETTLED';
    const impactReady = await request(app)
      .get(`/api/v2/admin/support/privacy-requests/${reqId}/impact`)
      .set('Authorization', 'Bearer admin');
    expect(impactReady.status).toBe(200);
    expect(impactReady.body.canApproveDeletion).toBe(true);

    const approveRes = await request(app)
      .patch(`/api/v2/admin/support/privacy-requests/${reqId}`)
      .set('Authorization', 'Bearer admin')
      .send({ status: 'APPROVED', resolution: 'Verified identity & executed deletion per customer request.' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.status).toBe('COMPLETED');
    expect(approveRes.body.deletionSummary.deletedCounts.addresses).toBe(1);
    expect(approveRes.body.deletionSummary.deletedCounts.connectQrLinksRevoked).toBe(1);

    // Verify all personal records deleted/revoked, profile anonymized, tokens revoked & invoices retained
    expect(tables.addresses).toHaveLength(0);
    expect(tables.wishlist).toHaveLength(0);
    expect(tables.searches).toHaveLength(0);
    expect(tables.pushDevices).toHaveLength(0);
    expect(tables.notifications).toHaveLength(0);
    expect(tables.connectLinks[0].status).toBe('REVOKED');
    expect(tables.connectAlerts[0].messagePreview).toBe('[REDACTED_AFTER_ACCOUNT_DELETION]');
    expect(tables.vehicles[0].registrationNumber).toBeNull();
    expect(tables.invoices).toHaveLength(1); // Retained for tax compliance
    expect(users[0].status).toBe('DEACTIVATED');
    expect(users[0].displayName).toBe('Deleted User');
    expect(users[0].phone).toBeNull();
    expect(users[0].email).toMatch(/^deleted\+.*@redacted\.vmotiv\.local$/);
    expect(revokeTokens).toHaveBeenCalledWith('uid-del-cust');
    expect(tables.auditEvents.some(e => e.action === 'PRIVACY_ACCOUNT_DELETION_EXECUTED')).toBe(true);

    // 5. Attempting to sign in or access /me with the deleted account returns a clear ACCOUNT_DELETED error
    const reLoginRes = await request(app)
      .post('/api/v2/auth/sync')
      .set('Authorization', 'Bearer customer');
    expect(reLoginRes.status).toBe(403);
    expect(reLoginRes.body.code).toBe('ACCOUNT_DELETED');
    expect(reLoginRes.body.message).toBe('Account is deleted and unable to recover. Kindly login through another account.');

    const meRes = await request(app)
      .get('/api/v2/me')
      .set('Authorization', 'Bearer customer');
    expect(meRes.status).toBe(403);
    expect(meRes.body.code).toBe('ACCOUNT_DELETED');
    expect(meRes.body.message).toBe('Account is deleted and unable to recover. Kindly login through another account.');

    // 6. Attempting to modify or revert a completed privacy request is blocked (409)
    const revertRes = await request(app)
      .patch(`/api/v2/admin/support/privacy-requests/${reqId}`)
      .set('Authorization', 'Bearer admin')
      .send({ status: 'PROCESSING', resolution: 'Trying to reopen' });
    expect(revertRes.status).toBe(409);
    expect(revertRes.body.code).toBe('PRIVACY_DELETION_ALREADY_COMPLETED');
  });
});
