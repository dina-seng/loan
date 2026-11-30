import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { prisma } from './db.js';
import { errorHandler, ok } from './errors.js';
import { authRouter } from './routes/auth.js';
import { authRequired } from './auth.js';
import { partnerRequired } from './partner.js';
import { partnersRouter } from './routes/partners.js';
import { productsRouter } from './routes/products.js';
import { dashboardRouter } from './routes/dashboard.js';
import { entriesRouter } from './routes/entries.js';
import { lendingRouter } from './routes/lending.js';
import { deliveriesRouter } from './routes/deliveries.js';
import { paymentsRouter } from './routes/payments.js';
import { settlementsRouter } from './routes/settlements.js';
import { periodClosingsRouter } from './routes/period-closings.js';
import { transactionsRouter } from './routes/transactions.js';
import { reportsRouter } from './routes/reports.js';
import { auditRouter } from './routes/audit.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(here, '../../web/dist');

const defaultCsp = helmet.contentSecurityPolicy.getDefaultDirectives();

function getAllowedOrigins() {
  const custom = (config.clientUrl || '').split(',').map((v) => v.trim()).filter(Boolean);
  const defaults = [
    'https://loan.dinacreator.space',
    'https://dinacreator.space',
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '',
  ].filter(Boolean);
  return Array.from(new Set([...custom, ...defaults]));
}

function isOriginAllowed(origin, req) {
  if (!origin) return true;
  const cleanOrigin = origin.replace(/\/$/, '').toLowerCase();
  const allowed = getAllowedOrigins().map((o) => o.replace(/\/$/, '').toLowerCase());
  if (allowed.includes(cleanOrigin)) return true;

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const hostHeader = (req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').toLowerCase();
    if (originHost && hostHeader && (originHost === hostHeader || hostHeader.startsWith(originHost))) {
      return true;
    }
  } catch { /* ignore */ }

  return false;
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const allowedOrigins = getAllowedOrigins();

  // Private business data must never appear in search engines.
  app.use((_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });
  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  });

  app.use(helmet({
    contentSecurityPolicy: config.isProduction ? {
      useDefaults: true,
      directives: {
        ...defaultCsp,
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:'],
        'connect-src': ["'self'", ...allowedOrigins],
      },
    } : false,
    crossOriginEmbedderPolicy: false,
  }));
  app.use(compression());
  app.use(cors((req, callback) => {
    const origin = req.headers.origin;
    const allowed = isOriginAllowed(origin, req);
    callback(null, {
      origin: allowed,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-Partner-Id'],
    });
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ ok: true, status: 'healthy', database: 'connected', timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ ok: false, status: 'unhealthy', database: 'disconnected' });
    }
  });

  const api = express.Router();
  api.get('/health', (_req, res) => ok(res, { status: 'ok' }));
  api.use('/auth', authRouter);
  api.use('/partners', partnersRouter);

  // The product catalog is shared by every partner; only login is required.
  api.use('/products', authRequired, productsRouter);

  // Every financial route is scoped to the selected partner before reaching its router.
  const partnerScoped = [
    '/dashboard', '/entries', '/lending', '/deliveries', '/payments',
    '/settlements', '/period-closings', '/transactions', '/reports', '/audit',
  ];
  api.use(partnerScoped, authRequired, partnerRequired);

  api.use('/dashboard', dashboardRouter);
  api.use('/entries', entriesRouter);
  api.use('/lending', lendingRouter);
  api.use('/deliveries', deliveriesRouter);
  api.use('/payments', paymentsRouter);
  api.use('/settlements', settlementsRouter);
  api.use('/period-closings', periodClosingsRouter);
  api.use('/transactions', transactionsRouter);
  api.use('/reports', reportsRouter);
  api.use('/audit', auditRouter);
  app.use('/api/v1', api);

  app.use('/api', (_req, res) => res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'រកមិនឃើញសេវាកម្មនេះទេ' } }));

  // When deployed as a single process, serve the built frontend from the same origin.
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    app.use(express.static(webDist, { index: false }));
    app.get('*', (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
