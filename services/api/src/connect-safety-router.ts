import { Router, type RequestHandler } from 'express';
import { z, ZodError } from 'zod';
import { authentication, type Identity, type VerifyToken } from './auth.js';
import type { AdminActor, AdminStore } from './admin-store.js';
import { HttpError } from './errors.js';
import { ConnectSafetyModerationService } from './connect-safety/moderation-service.js';

const uuid = z.string().uuid();

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  try {
    return schema.parse(value);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new HttpError(400, 'INVALID_INPUT', error.issues[0]?.message || 'Invalid input');
    }
    throw error;
  }
}

const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const casesQuerySchema = paginationQuery.extend({
  status: z
    .enum([
      'NEW',
      'TRIAGED',
      'ASSIGNED',
      'UNDER_REVIEW',
      'ACTION_REQUIRED',
      'RESOLVED',
      'FALSE_POSITIVE',
      'DUPLICATE',
      'ESCALATED',
      'CLOSED',
    ])
    .optional(),
  riskLevel: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  riskCategory: z.string().trim().max(60).optional(),
  communicationType: z.enum(['CHAT', 'VOICE_CALL', 'ALERT']).optional(),
  vehicleId: uuid.optional(),
  assignedEmployeeId: uuid.optional(),
  search: z.string().trim().max(120).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  sort: z.enum(['newest', 'risk_desc', 'priority_desc']).optional(),
});

const messagesQuerySchema = paginationQuery.extend({
  riskLevel: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  vehicleId: uuid.optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  sort: z.enum(['newest', 'risk_desc']).optional(),
});

const viewReasonBodySchema = z.object({
  reason: z.string().trim().min(5).max(500),
}).strict();

const moderationActionBodySchema = z.object({
  actionType: z.enum([
    'NOTE_ADDED',
    'CASE_ASSIGNED',
    'STATUS_CHANGED',
    'WARNING_ISSUED',
    'TEMP_RESTRICTION',
    'SESSION_SUSPENDED',
    'QR_BLOCKED',
    'BLOCK_LIFTED',
    'ESCALATED',
    'MARKED_FALSE_POSITIVE',
    'EVIDENCE_PRESERVED',
    'RESOLVED',
    'REOPENED',
  ]),
  reason: z.string().trim().min(5).max(1000),
  assigneeEmployeeId: uuid.optional(),
  nextStatus: z
    .enum([
      'NEW',
      'TRIAGED',
      'ASSIGNED',
      'UNDER_REVIEW',
      'ACTION_REQUIRED',
      'RESOLVED',
      'FALSE_POSITIVE',
      'DUPLICATE',
      'ESCALATED',
      'CLOSED',
    ])
    .optional(),
  durationMinutes: z.coerce.number().int().min(5).max(10_080).optional(),
}).strict();

const auditQuerySchema = paginationQuery.extend({
  action: z.string().trim().max(80).optional(),
  resourceType: z.string().trim().max(80).optional(),
});

const policyUpdateBodySchema = z.object({
  content: z.record(z.string(), z.unknown()),
  reason: z.string().trim().min(5).max(500),
}).strict();

const retentionSweepBodySchema = z.object({
  reason: z.string().trim().min(3).max(500).default('Manual retention sweep'),
}).strict();

/**
 * Admin Connect Safety & Moderation Router.
 * Mounted under /admin/connect-safety; requires authentication, AdminActor resolution,
 * MFA compliance on privileged access, and granular connect.* permissions on every route.
 */
export function createConnectSafetyAdminRouter(deps: {
  verify: VerifyToken;
  admin: AdminStore;
  service: ConnectSafetyModerationService;
}) {
  const router = Router();
  router.use(authentication(deps.verify));

  const requireSafetyActor: RequestHandler = async (_req, res, next) => {
    try {
      const identity = res.locals.identity as Identity;
      const actor = await deps.admin.actor(identity.uid);
      const mfaRequired =
        process.env.ENFORCE_ADMIN_MFA !== 'false' &&
        (process.env.ENFORCE_ADMIN_MFA === 'true' || process.env.NODE_ENV === 'test');
      if (mfaRequired && !identity.secondFactor) {
        throw new HttpError(403, 'ADMIN_MFA_REQUIRED');
      }
      res.locals.adminActor = actor;
      next();
    } catch (err) {
      next(err);
    }
  };

  router.use(requireSafetyActor);

  router.get('/overview', async (_req, res, next) => {
    try {
      res.json(await deps.service.getDashboardOverview(res.locals.adminActor as AdminActor));
    } catch (e) {
      next(e);
    }
  });

  router.get('/active-calls', async (req, res, next) => {
    try {
      const { page, limit } = parse(paginationQuery, req.query);
      res.json(await deps.service.listActiveCalls(res.locals.adminActor as AdminActor, page, limit));
    } catch (e) {
      next(e);
    }
  });

  router.get('/messages', async (req, res, next) => {
    try {
      const q = parse(messagesQuerySchema, req.query);
      res.json(
        await deps.service.listMessagesMetadata(res.locals.adminActor as AdminActor, {
          ...q,
          from: q.from ? new Date(q.from) : undefined,
          to: q.to ? new Date(q.to) : undefined,
        }),
      );
    } catch (e) {
      next(e);
    }
  });

  router.post('/messages/:messageId/view', async (req, res, next) => {
    try {
      const body = parse(viewReasonBodySchema, req.body);
      res.json(
        await deps.service.viewPermittedMessageContent(
          res.locals.adminActor as AdminActor,
          uuid.parse(req.params.messageId),
          body.reason,
          req.ip,
        ),
      );
    } catch (e) {
      next(e);
    }
  });

  router.get('/cases', async (req, res, next) => {
    try {
      const q = parse(casesQuerySchema, req.query);
      res.json(
        await deps.service.listModerationCases(res.locals.adminActor as AdminActor, {
          ...q,
          from: q.from ? new Date(q.from) : undefined,
          to: q.to ? new Date(q.to) : undefined,
        }),
      );
    } catch (e) {
      next(e);
    }
  });

  router.get('/cases/:id', async (req, res, next) => {
    try {
      const viewReason = typeof req.query.viewReason === 'string' ? req.query.viewReason : undefined;
      res.json(
        await deps.service.getModerationCaseDetail(
          res.locals.adminActor as AdminActor,
          uuid.parse(req.params.id),
          viewReason,
          req.ip,
        ),
      );
    } catch (e) {
      next(e);
    }
  });

  router.post('/cases/:id/actions', async (req, res, next) => {
    try {
      const body = parse(moderationActionBodySchema, req.body);
      res.status(201).json(
        await deps.service.applyModerationAction(
          res.locals.adminActor as AdminActor,
          uuid.parse(req.params.id),
          body,
          req.ip,
        ),
      );
    } catch (e) {
      next(e);
    }
  });

  router.post('/recordings/:recordingId/access', async (req, res, next) => {
    try {
      const body = parse(viewReasonBodySchema, req.body);
      res.json(
        await deps.service.requestRecordingAccess(
          res.locals.adminActor as AdminActor,
          uuid.parse(req.params.recordingId),
          body.reason,
          req.ip,
        ),
      );
    } catch (e) {
      next(e);
    }
  });

  router.get('/recordings/:recordingId/resolve', async (req, res, next) => {
    try {
      const signedToken = String(req.query.token || '');
      res.json(
        await deps.service.resolveRecordingWithSignedToken(
          res.locals.adminActor as AdminActor,
          uuid.parse(req.params.recordingId),
          signedToken,
        ),
      );
    } catch (e) {
      next(e);
    }
  });

  router.get('/management', async (req, res, next) => {
    try {
      const { page, limit } = parse(paginationQuery, req.query);
      res.json(await deps.service.listSafetyManagement(res.locals.adminActor as AdminActor, page, limit));
    } catch (e) {
      next(e);
    }
  });

  router.post('/blocks/:blockId/lift', async (req, res, next) => {
    try {
      const body = parse(viewReasonBodySchema, req.body);
      res.json(
        await deps.service.liftCommunicationBlock(
          res.locals.adminActor as AdminActor,
          uuid.parse(req.params.blockId),
          body.reason,
          req.ip,
        ),
      );
    } catch (e) {
      next(e);
    }
  });

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const q = parse(auditQuerySchema, req.query);
      res.json(await deps.service.listAuditLogs(res.locals.adminActor as AdminActor, q));
    } catch (e) {
      next(e);
    }
  });

  router.get('/policy', async (_req, res, next) => {
    try {
      res.json(await deps.service.getPolicy(res.locals.adminActor as AdminActor));
    } catch (e) {
      next(e);
    }
  });

  router.put('/policy', async (req, res, next) => {
    try {
      const body = parse(policyUpdateBodySchema, req.body);
      res.json(await deps.service.updatePolicy(res.locals.adminActor as AdminActor, body.content, body.reason, req.ip));
    } catch (e) {
      next(e);
    }
  });

  router.post('/retention/sweep', async (req, res, next) => {
    try {
      const body = parse(retentionSweepBodySchema, req.body || {});
      res.json(await deps.service.triggerRetentionSweep(res.locals.adminActor as AdminActor, body.reason, req.ip));
    } catch (e) {
      next(e);
    }
  });

  return router;
}
