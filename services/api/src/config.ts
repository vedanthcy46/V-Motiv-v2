import { z } from 'zod';

function parseOriginList(val?: string): string[] {
  if (!val) return [];
  return val
    .split(',')
    .map(s => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function normalizeOrigin(val?: string): string | undefined {
  if (!val) return undefined;
  const list = parseOriginList(val);
  return list[0];
}

/**
 * Connection settings for Neon. Added only when the address does not already set them, so anything chosen in the environment wins.
 *  - Timeouts so a cold database (Neon suspends idle compute) has time to wake instead of failing the first request.
 *  - On a pooled address ("-pooler" in the host): pgbouncer=true (required with Neon's pooler, which cannot keep prepared statements) and a
 *    connection limit. Prisma's own default is based on CPU count, which on a small instance is only a few connections, so concurrent
 *    requests would queue for one. The pooler multiplexes them, so a larger number is safe here. Change it with DB_CONNECTION_LIMIT.
 */
export function tuneDatabaseUrl(database: URL, env: NodeJS.ProcessEnv = {}): URL {
  if (!database.hostname.endsWith('.neon.tech')) return database;
  const set = (name: string, value: string) => { if (!database.searchParams.has(name)) database.searchParams.set(name, value); };
  set('connect_timeout', '30');
  set('pool_timeout', '30');
  if (database.hostname.includes('-pooler')) {
    // PgBouncer pooler endpoints can reject SCRAM channel_binding resets across cold wakes.
    database.searchParams.delete('channel_binding');
    set('pgbouncer', 'true');
    const limit = Number(env.DB_CONNECTION_LIMIT);
    set('connection_limit', String(Number.isInteger(limit) && limit >= 1 && limit <= 100 ? limit : 10));
  }
  return database;
}

export function readConfig(env: NodeJS.ProcessEnv) {
  const rawWebOrigin = env.WEB_ORIGIN;
  const parsedWebOrigins = parseOriginList(rawWebOrigin);
  const normalizedWebOrigin = parsedWebOrigins[0] || rawWebOrigin;

  const normalizedEnv = {
    ...env,
    WEB_ORIGIN: normalizedWebOrigin,
    ADMIN_WEB_ORIGIN: normalizeOrigin(env.ADMIN_WEB_ORIGIN),
    SALES_WEB_ORIGIN: normalizeOrigin(env.SALES_WEB_ORIGIN),
    INSPECTION_REVIEW_WEB_ORIGIN: normalizeOrigin(env.INSPECTION_REVIEW_WEB_ORIGIN),
    OPERATIONS_WEB_ORIGIN: normalizeOrigin(env.OPERATIONS_WEB_ORIGIN),
    FINANCE_WEB_ORIGIN: normalizeOrigin(env.FINANCE_WEB_ORIGIN),
  };

  const parsed = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4100),
    DATABASE_URL: z.url(),
    WEB_ORIGIN: z.url(),
    ADMIN_WEB_ORIGIN: z.url().optional(),
    SALES_WEB_ORIGIN: z.url().optional(),
    INSPECTION_REVIEW_WEB_ORIGIN: z.url().optional(),
    OPERATIONS_WEB_ORIGIN: z.url().optional(),
    FINANCE_WEB_ORIGIN: z.url().optional(),
    INSPECTOR_MOBILE_DEEP_LINK: z.string().url().optional(),
    FIREBASE_PROJECT_ID: z.string().trim().min(1),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().optional(),
    EMAIL_DELIVERY_ENABLED: z.enum(['true', 'false']).default('false'),
  }).parse(normalizedEnv);

  const config = {
    ...parsed,
    ALLOWED_ORIGINS: parsedWebOrigins.length > 0 ? parsedWebOrigins : [parsed.WEB_ORIGIN],
  };

  const database = new URL(config.DATABASE_URL);
  if (database.hostname.endsWith('.neon.tech')) {
    config.DATABASE_URL = tuneDatabaseUrl(database, env).toString();
  }
  if (!['postgres:', 'postgresql:'].includes(database.protocol)) throw new Error('PostgreSQL is required.');
  if (config.NODE_ENV !== 'production' &&
    (!['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) || !/^\/vmotiv_v2_(dev|test)$/.test(database.pathname))) {
    throw new Error('Development requires a local, isolated vmotiv_v2_dev or vmotiv_v2_test database.');
  }

  for (const originStr of config.ALLOWED_ORIGINS) {
    const origin = new URL(originStr);
    if (origin.origin !== originStr) throw new Error('WEB_ORIGIN must be an exact origin.');
    const loopbackOrigin = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
    if (config.NODE_ENV === 'production' &&
        ((origin.protocol !== 'https:' && !(origin.protocol === 'http:' && loopbackOrigin)) || env.FIREBASE_AUTH_EMULATOR_HOST)) {
      throw new Error('Production requires HTTPS for public web origins and forbids the Firebase auth emulator. HTTP is permitted only on loopback.');
    }
  }

  const optionalOrigins = [
    ['ADMIN_WEB_ORIGIN', config.ADMIN_WEB_ORIGIN],
    ['SALES_WEB_ORIGIN', config.SALES_WEB_ORIGIN],
    ['INSPECTION_REVIEW_WEB_ORIGIN', config.INSPECTION_REVIEW_WEB_ORIGIN],
    ['OPERATIONS_WEB_ORIGIN', config.OPERATIONS_WEB_ORIGIN],
    ['FINANCE_WEB_ORIGIN', config.FINANCE_WEB_ORIGIN],
  ] as const;
  for (const [name, value] of optionalOrigins) {
    if (value && new URL(value).origin !== value) throw new Error(`${name} must be an exact origin.`);
  }
  if (config.INSPECTOR_MOBILE_DEEP_LINK) {
    const inspectorLink = new URL(config.INSPECTOR_MOBILE_DEEP_LINK);
    if (!inspectorLink.protocol || inspectorLink.protocol === 'http:' || inspectorLink.protocol === 'https:') {
      throw new Error('INSPECTOR_MOBILE_DEEP_LINK must use the registered mobile-app URL scheme.');
    }
  }
  const adminOrigin = config.ADMIN_WEB_ORIGIN ? new URL(config.ADMIN_WEB_ORIGIN) : undefined;
  const adminLoopbackOrigin = adminOrigin ? ['localhost', '127.0.0.1', '[::1]'].includes(adminOrigin.hostname) : false;
  if (config.NODE_ENV === 'production' && adminOrigin &&
      adminOrigin.protocol !== 'https:' && !(adminOrigin.protocol === 'http:' && adminLoopbackOrigin)) {
    throw new Error('Production requires HTTPS for the Admin web origin. HTTP is permitted only on loopback.');
  }
  if (config.NODE_ENV === 'production') {
    for (const [name, value] of optionalOrigins.slice(1)) {
      if (!value) continue;
      const portalOrigin = new URL(value);
      const portalLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(portalOrigin.hostname);
      if (portalOrigin.protocol !== 'https:' && !(portalOrigin.protocol === 'http:' && portalLoopback)) {
        throw new Error(`Production requires HTTPS for ${name}. HTTP is permitted only on loopback.`);
      }
    }
  }
  if (config.EMAIL_DELIVERY_ENABLED === 'true' &&
      (!config.RESEND_API_KEY || !config.EMAIL_FROM || !config.EMAIL_FROM.includes('@'))) {
    throw new Error('Email delivery requires RESEND_API_KEY and a verified EMAIL_FROM sender.');
  }
  return config;
}
export type Config = ReturnType<typeof readConfig>;

