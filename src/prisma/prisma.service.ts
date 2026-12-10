import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

const DEFAULT_POOL_MAX = 10;
const DEFAULT_POOL_TIMEOUT_SECONDS = 10;

export function buildDatabaseUrl(
  rawUrl?: string,
  poolMaxEnv?: string,
): string | undefined {
  if (!rawUrl) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }

  const parsedMax = Number.parseInt(poolMaxEnv ?? '', 10);
  const poolMax =
    Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : DEFAULT_POOL_MAX;

  if (!parsed.searchParams.has('connection_limit')) {
    parsed.searchParams.set('connection_limit', String(poolMax));
  }
  if (!parsed.searchParams.has('pool_timeout')) {
    parsed.searchParams.set('pool_timeout', String(DEFAULT_POOL_TIMEOUT_SECONDS));
  }

  return parsed.toString();
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const url = buildDatabaseUrl(
      process.env.DATABASE_URL,
      process.env.DB_POOL_MAX,
    );
    super(url ? { datasources: { db: { url } } } : undefined);
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
