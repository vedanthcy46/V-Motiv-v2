import { Router, type RequestHandler } from 'express';
import { z, ZodError } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { authentication, optionalAuthentication, type Identity, type VerifyToken } from '../auth.js';
import type { AdminActor, AdminStore } from '../admin-store.js';
import { requirePermission } from '../admin-store.js';
import { HttpError } from '../errors.js';
import { FestivalStore } from './store.js';
import {
  FESTIVAL_STATUSES,
  festivalActionReasonInput,
  festivalAssetCreateInput,
  festivalCampaignCreateInput,
  festivalCampaignUpdateInput,
  festivalInteractionInput,
  festivalPriorityInput,
  festivalRejectInput,
} from './schema.js';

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

export const FESTIVAL_OPERATIONS_ROLES = ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'];
export const FESTIVAL_MANAGE_PERMISSION = 'festival.manage';

export async function requireFestivalManager(db: PrismaClient, uid: string): Promise<{ userId: string }> {
  const employee = await db.employee.findFirst({
    where: { active: true, status: 'ACTIVE', user: { firebaseUid: uid, status: 'ACTIVE' } },
    include: { roleAssignments: { include: { role: true } } },
  });
  if (!employee) throw new HttpError(403, 'FESTIVAL_ACCESS_DENIED');
  const roles = [employee.role as string, ...employee.roleAssignments.map((r) => r.role.key)];
  if (!roles.some((r) => FESTIVAL_OPERATIONS_ROLES.includes(r)) && !employee.permissions.includes(FESTIVAL_MANAGE_PERMISSION)) {
    throw new HttpError(403, 'FESTIVAL_ACCESS_DENIED', 'You do not have permission to manage festival campaigns.');
  }
  return { userId: employee.userId };
}

export function createFestivalOperationsRouter(deps: {
  verify: VerifyToken;
  db: PrismaClient;
  store: FestivalStore;
  signUpload: () => { cloudName: string; apiKey: string; timestamp: number; folder: string; signature: string } | null;
}) {
  const router = Router();
  router.use(authentication(deps.verify));

  const staff = async (res: { locals: Record<string, unknown> }) =>
    requireFestivalManager(deps.db, (res.locals.identity as Identity).uid);

  router.get('/templates', async (_req, res) => {
    await staff(res);
    res.json({ templates: deps.store.listTemplates() });
  });

  router.get('/', async (req, res) => {
    await staff(res);
    const q = parse(z.object({ status: z.enum(FESTIVAL_STATUSES).optional() }).strip(), req.query);
    res.json(await deps.store.listCampaigns({ status: q.status }));
  });

  router.post('/upload-signature', async (_req, res) => {
    await staff(res);
    const signed = deps.signUpload();
    if (!signed) throw new HttpError(503, 'MEDIA_UPLOAD_NOT_CONFIGURED', 'Media uploads are not configured yet.');
    res.json(signed);
  });

  router.get('/:id', async (req, res) => {
    await staff(res);
    res.json(await deps.store.getCampaignDetail(parse(uuid, req.params.id)));
  });

  router.post('/', async (req, res) => {
    const who = await staff(res);
    const body = parse(festivalCampaignCreateInput, req.body);
    res.status(201).json(await deps.store.createCampaign(who.userId, body));
  });

  router.patch('/:id', async (req, res) => {
    const who = await staff(res);
    const id = parse(uuid, req.params.id);
    const body = parse(festivalCampaignUpdateInput, req.body);
    res.json(await deps.store.updateCampaign(who.userId, id, body));
  });

  router.post('/:id/assets', async (req, res) => {
    const who = await staff(res);
    const id = parse(uuid, req.params.id);
    const body = parse(festivalAssetCreateInput, req.body);
    res.status(201).json(await deps.store.addAsset(who.userId, id, body));
  });

  router.delete('/:id/assets/:assetId', async (req, res) => {
    const who = await staff(res);
    res.json(await deps.store.removeAsset(who.userId, parse(uuid, req.params.id), parse(uuid, req.params.assetId)));
  });

  router.post('/:id/submit', async (req, res) => {
    const who = await staff(res);
    res.json(await deps.store.submitForApproval(who.userId, parse(uuid, req.params.id)));
  });

  router.delete('/:id', async (req, res) => {
    const who = await staff(res);
    res.json(await deps.store.deleteDraft(who.userId, parse(uuid, req.params.id)));
  });

  return router;
}

export function createFestivalAdminRouter(deps: {
  verify: VerifyToken;
  admin: AdminStore;
  store: FestivalStore;
}) {
  const router = Router();
  router.use(authentication(deps.verify));

  const requireAdmin: RequestHandler = async (_req, res, next) => {
    try {
      const identity = res.locals.identity as Identity;
      const actor = await deps.admin.actor(identity.uid);
      const mfaRequired =
        process.env.ENFORCE_ADMIN_MFA !== 'false' &&
        (process.env.ENFORCE_ADMIN_MFA === 'true' || process.env.NODE_ENV === 'test');
      if (mfaRequired && !identity.secondFactor) throw new HttpError(403, 'ADMIN_MFA_REQUIRED');
      res.locals.adminActor = actor;
      next();
    } catch (error) {
      next(error);
    }
  };
  router.use(requireAdmin);

  const publishActor = (res: { locals: Record<string, unknown> }): AdminActor => {
    const actor = res.locals.adminActor as AdminActor;
    requirePermission(actor, 'festival.publish');
    return actor;
  };

  router.get('/', async (req, res) => {
    publishActor(res);
    const q = parse(z.object({ status: z.enum(FESTIVAL_STATUSES).optional() }).strip(), req.query);
    res.json(await deps.store.listCampaigns({ status: q.status }));
  });

  router.get('/:id', async (req, res) => {
    publishActor(res);
    res.json(await deps.store.getCampaignDetail(parse(uuid, req.params.id)));
  });

  router.post('/:id/approve', async (req, res) => {
    const actor = publishActor(res);
    const body = parse(festivalActionReasonInput, req.body ?? {});
    res.json(await deps.store.approveCampaign(actor.userId, parse(uuid, req.params.id), body.reason));
  });

  router.post('/:id/reject', async (req, res) => {
    const actor = publishActor(res);
    const body = parse(festivalRejectInput, req.body);
    res.json(await deps.store.rejectCampaign(actor.userId, parse(uuid, req.params.id), body.reason));
  });

  router.post('/:id/publish', async (req, res) => {
    const actor = publishActor(res);
    res.json(await deps.store.publishCampaign(actor.userId, parse(uuid, req.params.id)));
  });

  router.post('/:id/pause', async (req, res) => {
    const actor = publishActor(res);
    const body = parse(festivalActionReasonInput, req.body ?? {});
    res.json(await deps.store.pauseCampaign(actor.userId, parse(uuid, req.params.id), body.reason));
  });

  router.post('/:id/resume', async (req, res) => {
    const actor = publishActor(res);
    res.json(await deps.store.resumeCampaign(actor.userId, parse(uuid, req.params.id)));
  });

  router.post('/:id/cancel', async (req, res) => {
    const actor = publishActor(res);
    const body = parse(festivalActionReasonInput, req.body ?? {});
    res.json(await deps.store.cancelCampaign(actor.userId, parse(uuid, req.params.id), body.reason));
  });

  router.patch('/:id/priority', async (req, res) => {
    const actor = publishActor(res);
    const body = parse(festivalPriorityInput, req.body);
    res.json(await deps.store.updatePriority(actor.userId, parse(uuid, req.params.id), body.priority, body.reason));
  });

  return router;
}

export function createFestivalPublicRouter(deps: {
  verify: VerifyToken;
  db: PrismaClient;
  store: FestivalStore;
  limiter?: RequestHandler;
}) {
  const router = Router();
  const maybeAuth = optionalAuthentication(deps.verify);
  if (deps.limiter) router.use('/festivals', deps.limiter);

  router.get('/festivals/active', maybeAuth, async (req, res) => {
    const q = parse(
      z.object({
        city: z.string().trim().max(80).optional(),
        appVersion: z.string().trim().max(40).optional(),
      }).strip(),
      req.query,
    );

    const identity = res.locals.identity as Identity | undefined;
    let resolvedCity = q.city ?? null;
    let isSignedIn = false;
    let isNewUser = false;

    if (identity?.uid) {
      try {
        const user = await deps.db.user.findUnique({
          where: { firebaseUid: identity.uid },
          select: { id: true, preferredCity: true, createdAt: true },
        });
        if (user) {
          isSignedIn = true;
          if (!resolvedCity && user.preferredCity) resolvedCity = user.preferredCity;
          isNewUser = Date.now() - user.createdAt.getTime() <= 7 * 24 * 60 * 60 * 1000;
        }
      } catch {
        // fail-open to anonymous active festival
      }
    }

    const result = await deps.store.getActiveForClient({
      city: resolvedCity,
      appVersion: q.appVersion,
      isSignedIn,
      isNewUser,
    });

    if (isSignedIn) {
      res.setHeader('Cache-Control', 'private, max-age=30');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
      res.setHeader('ETag', result.etag);
      if (req.headers['if-none-match'] === result.etag) {
        res.status(304).end();
        return;
      }
    }

    res.json({
      serverNow: result.serverNow,
      activeCampaign: result.activeCampaign,
    });
  });

  router.post('/festivals/interactions', maybeAuth, async (req, res) => {
    const body = parse(festivalInteractionInput, req.body);
    const identity = res.locals.identity as Identity | undefined;
    let userId: string | null = null;
    if (identity?.uid) {
      const user = await deps.db.user
        .findUnique({ where: { firebaseUid: identity.uid }, select: { id: true } })
        .catch(() => null);
      userId = user?.id ?? null;
    }

    res.json(
      await deps.store.recordInteraction({
        campaignId: body.campaignId,
        eventType: body.eventType,
        screenKey: body.screenKey,
        userId,
        deviceKey: body.deviceKey ?? null,
      }),
    );
  });

  return router;
}
