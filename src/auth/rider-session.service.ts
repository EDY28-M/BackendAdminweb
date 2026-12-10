import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

export interface RiderTokenPair {
  access_token: string;
  refresh_token: string;
}

interface RiderIdentity {
  userId: string;
  email: string | null;
  riderProfileId: string;
}

const RIDER_SCOPE = 'rider';

/**
 * Issues rider sessions for the web rider portal (`POST /auth/rider/login`).
 *
 * Tokens use the same secrets and `user_sessions` table as app_backend, which
 * owns the session lifecycle: the mobile app signs riders in through
 * app_backend's `/api/auth/login`, and refresh tokens carrying
 * `scope: 'rider'` rotate through app_backend's `/api/auth/refresh`, which
 * keeps the rider scope only while the rider profile stays active.
 */
@Injectable()
export class RiderSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async issue(identity: RiderIdentity): Promise<RiderTokenPair> {
    const sessionId = crypto.randomUUID();
    const tokens = await this.signPair(identity, sessionId);
    await this.prisma.user_sessions.create({
      data: this.sessionData(sessionId, identity.userId, tokens.refresh_token),
    });
    return tokens;
  }

  private async signPair(
    identity: RiderIdentity,
    sessionId: string,
  ): Promise<RiderTokenPair> {
    const claims = {
      sub: identity.userId,
      rider_profile_id: identity.riderProfileId,
      scope: RIDER_SCOPE,
    };
    const [accessToken, refreshToken] = await Promise.all([
      // Access tokens use the module defaults (JWT_SECRET / JWT_EXPIRES_IN).
      this.jwtService.signAsync({ ...claims, email: identity.email }),
      this.jwtService.signAsync(
        { ...claims, jti: sessionId },
        {
          secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
          expiresIn: this.config.get<NonNullable<JwtSignOptions['expiresIn']>>(
            'JWT_REFRESH_EXPIRES_IN',
            '7d',
          ),
        },
      ),
    ]);
    return { access_token: accessToken, refresh_token: refreshToken };
  }

  private sessionData(sessionId: string, userId: string, refreshToken: string) {
    const payload = this.jwtService.decode<{ exp?: number }>(refreshToken);
    if (typeof payload?.exp !== 'number') {
      throw new Error('Refresh token sin expiración');
    }
    return {
      id: sessionId,
      user_id: userId,
      refresh_token_hash: this.hash(refreshToken),
      device_name: 'FastGo Repartidor',
      expires_at: new Date(payload.exp * 1000),
    };
  }

  private hash(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }
}
