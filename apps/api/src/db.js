import { PrismaClient } from '@prisma/client';
import { config } from './config.js';

function buildDatasourceUrl(rawUrl) {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('-pooler') && !parsed.searchParams.has('pgbouncer')) {
      parsed.searchParams.set('pgbouncer', 'true');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const globalForPrisma = globalThis;
const datasourceUrl = buildDatasourceUrl(config.databaseUrl);

export const prisma = globalForPrisma.__businessLedgerPrisma || new PrismaClient({
  ...(datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : {}),
  log: config.nodeEnv === 'test' ? [] : config.isProduction ? ['error'] : ['error', 'warn'],
});

if (!config.isProduction) {
  globalForPrisma.__businessLedgerPrisma = prisma;
}

export async function disconnectDb() {
  await prisma.$disconnect();
}
