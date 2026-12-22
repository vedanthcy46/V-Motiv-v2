import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createCashfreeRouter, serviceAmountDue } from '../src/cashfree-router.js';
import { HttpError } from '../src/errors.js';
import { PrismaServiceStore } from '../src/service-store.js';

type Any = any;

const diagnosticPlan = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ planId: 'DIAGNOSTIC_FEE', payNowPaise: '50000', balancePaise: '0', categoryTitle: 'General check', paidAt: null, ...extra });

describe('serviceAmountDue (what the customer can pay for a service request)', () => {
  it('computes due amount from outstanding balance and unpaid plan safely', () => {
    expect(serviceAmountDue({ outstandingBalancePaise: 0n, verifiedPaidPaise: 0n, paymentPlanSnapshot: diagnosticPlan() })).toBe(50000n);
    expect(serviceAmountDue({ outstandingBalancePaise: 0n, verifiedPaidPaise: 50000n, paymentPlanSnapshot: diagnosticPlan() })).toBe(0n);
    expect(serviceAmountDue({ outstandingBalancePaise: 120000n, verifiedPaidPaise: 0n, paymentPlanSnapshot: diagnosticPlan() })).toBe(120000n);
    expect(serviceAmountDue({ outstandingBalancePaise: 0n, paymentPlanSnapshot: 'not json' })).toBe(0n);
    expect(serviceAmountDue({ outstandingBalancePaise: 0n, paymentPlanSnapshot: null })).toBe(0n);
  });
});

describe('Cashfree order enforcement for service requests', () => {
  const verify = async () => ({ uid: 'firebase-1', email: 'buyer@example.com', email_verified: true, name: 'Buyer', firebase: { sign_in_provider: 'google.com' } }) as Any;
  function build(serviceRow: Any) {
    process.env.CASHFREE_APP_ID = 'TEST_APP';
    process.env.CASHFREE_SECRET_KEY = 'cfsk_test_secret';
    const orders = new Map<string, Any>();
    const db: Any = {
      user: { findFirst: vi.fn(async () => ({ id: '11111111-1111-4111-8111-111111111111', email: 'buyer@example.com', displayName: 'Buyer', phone: '9876543210' })) },
      serviceRequest: { findFirst: vi.fn(async () => serviceRow) },
      gatewayOrder: {
        create: vi.fn(async ({ data }: Any) => { orders.set(data.orderId, data); return data; }),
        findUnique: vi.fn(async ({ where }: Any) => orders.get(where.orderId) ?? null),
        update: vi.fn(),
      },
    };
    const fetchImpl = async (_url: string, init: Any) => ({
      ok: true,
      status: 200,
      json: async () => ({ order_id: JSON.parse(init.body).order_id, payment_session_id: 'session_test_123456', order_status: 'ACTIVE' }),
    });
    const app = express();
    app.use(express.json());
    app.use('/api/v2', createCashfreeRouter({ verify: verify as Any, db, gateway: { fetchImpl: fetchImpl as Any } }));
    app.use((err: Any, _req: Any, res: Any, _next: Any) => {
      res.status(err instanceof HttpError ? err.status : 400).json({ code: err.code ?? 'BAD_REQUEST' });
    });
    return { app, db };
  }
  const REQUEST_ID = '33333333-3333-4333-8333-333333333333';

  it('blocks Cashfree payment before service completion', async () => {
    const { app } = build({
      id: REQUEST_ID,
      requestNumber: 'SRV-1',
      status: 'APPOINTMENT_SCHEDULED',
      outstandingBalancePaise: 50000n,
      verifiedPaidPaise: 0n,
      paymentPlanSnapshot: null,
      invoices: [],
    });
    const res = await request(app)
      .post('/api/v2/payments/cashfree/orders')
      .set('Authorization', 'Bearer t')
      .send({ kind: 'SERVICE', referenceId: REQUEST_ID });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('SERVICE_PAYMENT_AFTER_COMPLETION_ONLY');
  });

  it('blocks partial gateway amounts and allows full order once service completes / invoice is issued', async () => {
    const { app } = build({
      id: REQUEST_ID,
      requestNumber: 'SRV-1',
      status: 'INVOICE_GENERATED',
      outstandingBalancePaise: 50000n,
      verifiedPaidPaise: 0n,
      paymentPlanSnapshot: null,
      invoices: [{ id: 'inv-1' }],
    });
    const partial = await request(app)
      .post('/api/v2/payments/cashfree/orders')
      .set('Authorization', 'Bearer t')
      .send({ kind: 'SERVICE', referenceId: REQUEST_ID, amountPaise: '25000' });
    expect(partial.status).toBe(400);
    expect(partial.body.code).toBe('PARTIAL_PAYMENT_NOT_ALLOWED');

    const full = await request(app)
      .post('/api/v2/payments/cashfree/orders')
      .set('Authorization', 'Bearer t')
      .send({ kind: 'SERVICE', referenceId: REQUEST_ID, amountPaise: '50000' });
    expect(full.status).toBe(201);
    expect(full.body).toMatchObject({ provider: 'CASHFREE', amountPaise: '50000' });
  });
});

describe('settling the service payment after completion', () => {
  const REQUEST_ID = '33333333-3333-4333-8333-333333333333';
  function makeStore(sr: Record<string, unknown>) {
    const request = { id: REQUEST_ID, customerId: 'cust-1', status: 'APPOINTMENT_SCHEDULED', payments: [], invoices: [], estimates: [], outstandingBalancePaise: 0n, verifiedPaidPaise: 0n, ...sr };
    const created: Any[] = [];
    const tx: Any = {
      servicePaymentRecord: {
        create: vi.fn(async ({ data }: Any) => { const row = { id: 'pay-1', ...data }; created.push(row); return row; }),
        findMany: vi.fn(async () => created),
      },
      serviceRequest: { update: vi.fn() },
      serviceInvoice: { update: vi.fn() },
      serviceHistoryEvent: { create: vi.fn() },
    };
    const db: Any = {
      serviceRequest: { findFirst: vi.fn(async () => request) },
      servicePaymentRecord: { findFirst: vi.fn(async () => null) },
      $transaction: vi.fn(async (fn: Any) => fn(tx)),
    };
    return { store: new PrismaServiceStore(db), tx };
  }
  const proof = { paymentGateway: 'RAZORPAY', gatewayOrderId: 'order_1', gatewayPaymentId: 'pay_1', gatewaySignature: 'sig', amountPaise: 50000n };

  it('rejects online gateway verification before completion and marks the job PAID once invoiced & settled in full', async () => {
    const early = makeStore({ status: 'APPOINTMENT_SCHEDULED', outstandingBalancePaise: 50000n });
    await expect(early.store.verifyCustomerGatewayPayment('cust-1', REQUEST_ID, proof)).rejects.toMatchObject({
      code: 'SERVICE_PAYMENT_AFTER_COMPLETION_ONLY',
    });

    const invoiced = makeStore({
      status: 'INVOICED',
      outstandingBalancePaise: 50000n,
      invoices: [{ id: 'inv-1', totalAmountPaise: 50000n, outstandingPaise: 50000n }],
      paymentPlanSnapshot: null,
    });
    const result: Any = await invoiced.store.verifyCustomerGatewayPayment('cust-1', REQUEST_ID, proof);
    expect(result.requestStatus).toBe('PAID');
    expect(invoiced.tx.serviceRequest.update.mock.calls[0][0].data.status).toBe('PAID');
  });
});

describe('counter and finance payments before there is a bill', () => {
  const REQUEST_ID = '33333333-3333-4333-8333-333333333333';
  function makeCounterStore(sr: Record<string, unknown>) {
    const request = { id: REQUEST_ID, customerId: 'cust-1', status: 'APPOINTMENT_SCHEDULED', payments: [], invoices: [], estimates: [], outstandingBalancePaise: 399900n, verifiedPaidPaise: 0n, ...sr };
    const created: Any[] = [];
    const tx: Any = {
      servicePaymentRecord: {
        create: vi.fn(async ({ data }: Any) => { const row = { id: 'pay-1', ...data }; created.push(row); return row; }),
        findMany: vi.fn(async () => created.filter(p => p.status === 'PAID_VERIFIED')),
      },
      serviceCustodyRecord: { findFirst: vi.fn(async () => null) },
      serviceRequest: { update: vi.fn() },
      serviceInvoice: { update: vi.fn() },
      serviceHistoryEvent: { create: vi.fn() },
    };
    const db: Any = { serviceRequest: { findUnique: vi.fn(async () => request) }, $transaction: vi.fn(async (fn: Any) => fn(tx)) };
    return { store: new PrismaServiceStore(db), tx };
  }

  it('counter payments still work cleanly for advisor workflows', async () => {
    const { store, tx } = makeCounterStore({ status: 'PAYMENT_PENDING', outstandingBalancePaise: 50000n, invoices: [{ id: 'inv-1', totalAmountPaise: 450000n }], verifiedPaidPaise: 399900n });
    tx.servicePaymentRecord.findMany.mockResolvedValueOnce([{ amountPaise: 399900n }, { amountPaise: 50100n }]);
    await store.recordPayment('advisor-1', REQUEST_ID, { type: 'FINAL_SETTLEMENT', amountPaise: 50100n });
    expect(tx.serviceRequest.update.mock.calls[0][0].data.status).toBe('PAID');
  });
});
