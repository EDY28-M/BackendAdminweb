import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RiderSessionService } from './rider-session.service';

const ACCESS_SECRET = 'unit-access-secret';
const REFRESH_SECRET = 'unit-refresh-secret';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PROFILE_ID = '22222222-2222-4222-8222-222222222222';

describe('RiderSessionService', () => {
  it('issues a rider-scoped access token and a persisted refresh session', async () => {
    const create = jest.fn(({ data }: { data: unknown }) =>
      Promise.resolve(data),
    );
    const prisma = {
      user_sessions: { create },
    } as unknown as PrismaService;
    const jwt = new JwtService({
      secret: ACCESS_SECRET,
      signOptions: { expiresIn: '15m' },
    });
    const config = new ConfigService({
      JWT_REFRESH_SECRET: REFRESH_SECRET,
      JWT_REFRESH_EXPIRES_IN: '7d',
    });
    const service = new RiderSessionService(prisma, jwt, config);

    const tokens = await service.issue({
      userId: USER_ID,
      email: 'rider@fastgo.pe',
      riderProfileId: PROFILE_ID,
    });

    const access = jwt.verify<Record<string, unknown>>(tokens.access_token);
    expect(access).toMatchObject({
      sub: USER_ID,
      rider_profile_id: PROFILE_ID,
      scope: 'rider',
    });
    const refresh = jwt.verify<Record<string, unknown>>(tokens.refresh_token, {
      secret: REFRESH_SECRET,
    });
    expect(refresh).toMatchObject({ scope: 'rider', sub: USER_ID });
    const [[{ data: session }]] = create.mock.calls as Array<
      [{ data: Record<string, unknown> }]
    >;
    expect(session).toMatchObject({
      id: refresh.jti,
      user_id: USER_ID,
      refresh_token_hash: createHash('sha256')
        .update(tokens.refresh_token)
        .digest('hex'),
      expires_at: new Date((refresh.exp as number) * 1000),
    });
  });
});
