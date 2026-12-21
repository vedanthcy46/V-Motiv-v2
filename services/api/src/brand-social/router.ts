import { Router, type RequestHandler } from 'express';
import { z, ZodError } from 'zod';
import { authentication, type Identity, type VerifyToken } from '../auth.js';
import type { AdminActor, AdminStore } from '../admin-store.js';
import { requirePermission } from '../admin-store.js';
import { HttpError } from '../errors.js';
import { BrandSocialStore } from './store.js';
import { adminYouTubeConfigInput, onboardingYouTubeEventInput } from './schema.js';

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

export function createBrandSocialPublicRouter(deps: { store: BrandSocialStore; limiter?: RequestHandler }) {
  const router = Router();
  if (deps.limiter) router.use('/social-links', deps.limiter);
  router.get('/social-links/youtube', async (_req, res) => {
    const config = await deps.store.getPublicYouTubeConfig();
    res.setHeader('Cache-Control', 'public, max-age=120, stale-while-revalidate=300');
    res.json(config);
  });
  return router;
}

export function createBrandSocialCustomerRouter(deps: { verify: VerifyToken; store: BrandSocialStore }) {
  const router = Router();
  const auth = authentication(deps.verify);

  router.get('/me/onboarding/youtube', auth, async (req, res) => {
    const identity = res.locals.identity as Identity;
    const isNewSignupSession = String(req.query.justRegistered ?? '').toLowerCase() === 'true';
    res.json(
      await deps.store.getCustomerYouTubeOnboarding({
        uid: identity.uid,
        isNewSignupSession,
      }),
    );
  });

  router.post('/me/onboarding/youtube/event', auth, async (req, res) => {
    const identity = res.locals.identity as Identity;
    const body = parse(onboardingYouTubeEventInput, req.body);
    res.json(await deps.store.recordCustomerYouTubeEvent(identity.uid, body.event));
  });

  return router;
}

export function createBrandSocialAdminRouter(deps: {
  verify: VerifyToken;
  admin: AdminStore;
  store: BrandSocialStore;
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

  const socialActor = (res: { locals: Record<string, unknown> }): AdminActor => {
    const actor = res.locals.adminActor as AdminActor;
    requirePermission(actor, 'brand_social.manage');
    return actor;
  };

  router.get('/youtube', async (_req, res) => {
    socialActor(res);
    res.json(await deps.store.getAdminYouTubeConfig());
  });

  router.put('/youtube', async (req, res) => {
    const actor = socialActor(res);
    const body = parse(adminYouTubeConfigInput, req.body);
    res.json(await deps.store.saveYouTubeConfig(actor.userId, body));
  });

  return router;
}
