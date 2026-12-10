import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { RiderSessionService } from './rider-session.service';

interface SessionRow {
  id: string;
  user_id: string;
  refresh_token_hash: string;
  expires_at: Date;
  revoked_at: Date | null;
}

const ACCESS_SECRET = 'unit-access-secret';
const REFRESH_SECRET = 'unit-refresh-secret';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PROFILE_ID = '22222222-2222-4222-8222-222222222222';

function activeRiderUser(overrides: Record<string, unknown> = {}) {
  return {
    id: USER_ID,
    email: 'rider@fastgo.pe',
    status: 'active',
    user_roles: [{ roles: { code: 'rider' } }],
    rider_profiles: { id: PROFILE_ID, status: 'active' },
    ...overrides,
  };
}

function buildService(user: Record<string, unknown> = activeRiderUser()) {
  const sessions = new Map<string, SessionRow>();
  const matches = (row: SessionRow, where: Record<string, unknown>) => {
    if (where.id !== undefined && row.id !== where.id) return false;
    if (where.user_id !== undefined && row.user_id !== where.user_id)
      return false;
    if ('revoked_at' in where && where.revoked_at === null && row.revoked_at)
      return false;
    const expires = where.expires_at as { gt?: Date } | undefined;
    if (expires?.gt && !(row.expires_at > expires.gt)) return false;
    return true;
  };
  const userSessions = {
    create: jest.fn(({ data }: { data: SessionRow }) => {
      sessions.set(data.id, { ...data, revoked_at: null });
      return Promise.resolve(data);
    }),
    findUnique: jest.fn(({ where }: { where: { id: string } }) =>
      Promise.resolve(sessions.get(where.id) ?? null),
    ),
    updateMany: jest.fn(
      ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: { revoked_at: Date };
      }) => {
        let count = 0;
        for (const row of sessions.values()) {
          if (matches(row, where)) {
            row.revoked_at = data.revoked_at;
            count++;
          }
        }
        return Promise.resolve({ count });
      },
    ),
  };
  const prisma = {
    user_sessions: userSessions,
    users: { findUnique: jest.fn().mockResolvedValue(user) },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ user_sessions: userSessions }),
  } as unknown as PrismaService;

  const jwt = new JwtService({
    secret: ACCESS_SECRET,
    signOptions: { expiresIn: '15m' },
  });
  const config = new ConfigService({
    JWT_REFRESH_SECRET: REFRESH_SECRET,
    JWT_REFRESH_EXPIRES_IN: '7d',
  });
  return {
    service: new RiderSessionService(prisma, jwt, config),
    sessions,
    jwt,
  };
}

const identity = {
  userId: USER_ID,
  email: 'rider@fastgo.pe',
  riderProfileId: PROFILE_ID,
};

describe('RiderSessionService', () => {
  it('issues a rider-scoped access token and a persisted refresh session', async () => {
    const { service, sessions, jwt } = buildService();
    const tokens = await service.issue(identity);

    const access = jwt.verify<Record<string, unknown>>(tokens.access_token);
    expect(access).toMatchObject({
      sub: USER_ID,
      rider_profile_id: PROFILE_ID,
      scope: 'rider',
    });
    const refresh = jwt.verify<Record<string, unknown>>(tokens.refresh_token, {
      secret: REFRESH_SECRET,
    });
    expect(refresh.scope).toBe('rider');
    expect(sessions.get(refresh.jti as string)?.revoked_at).toBeNull();
  });

  it('rotates: revokes the presented session and creates a new one', async () => {
    const { service, sessions } = buildService();
    const first = await service.issue(identity);
    const second = await service.rotate(first.refresh_token);

    expect(second.refresh_token).not.toBe(first.refresh_token);
    const rows = [...sessions.values()];
    expect(rows).toHaveLength(2);
    expect(rows.filter((row) => row.revoked_at === null)).toHaveLength(1);
  });

  it('treats a reused refresh token as replay and revokes every session', async () => {
    const { service, sessions } = buildService();
    const first = await service.issue(identity);
    await service.rotate(first.refresh_token);

    await expect(service.rotate(first.refresh_token)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect([...sessions.values()].every((row) => row.revoked_at)).toBe(true);
  });

  it('refuses customer refresh tokens without the rider scope', async () => {
    const { service, jwt } = buildService();
    const customerRefresh = jwt.sign(
      { sub: USER_ID, roles: ['customer'], jti: 'session-x' },
      { secret: REFRESH_SECRET },
    );
    await expect(service.rotate(customerRefresh)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('stops refreshing once the rider profile is no longer active', async () => {
    const { service } = buildService(
      activeRiderUser({ rider_profiles: { id: PROFILE_ID, status: 'paused' } }),
    );
    const tokens = await service.issue(identity);
    await expect(service.rotate(tokens.refresh_token)).rejects.toThrow(
      'Tu cuenta de repartidor no está activa',
    );
  });

  it('revokes only the presented session and is idempotent', async () => {
    const { service, sessions } = buildService();
    const kept = await service.issue(identity);
    const closed = await service.issue(identity);

    await service.revoke(closed.refresh_token);
    await service.revoke(closed.refresh_token);
    await service.revoke('not-a-token');

    const active = [...sessions.values()].filter((row) => !row.revoked_at);
    expect(active).toHaveLength(1);
    await expect(service.rotate(kept.refresh_token)).resolves.toBeDefined();
  });
});
