import { Injectable, UnauthorizedException } from '@nestjs/common';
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

interface RiderRefreshPayload {
  sub?: unknown;
  rider_profile_id?: unknown;
  scope?: unknown;
  jti?: unknown;
  exp?: number;
}

const RIDER_SCOPE = 'rider';

/**
 * Long-lived rider sessions for the mobile app.
 *
 * Mirrors app_backend's rotating refresh-token model on the shared
 * `user_sessions` table (same database, same JWT secrets): every refresh
 * revokes the presented session and creates a new one, and presenting an
 * already-revoked token is treated as a replay that revokes every active
 * session of that user. Refresh tokens carry `scope: 'rider'` so a customer
 * refresh token can never mint a rider-scoped access token.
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

  async rotate(refreshToken: string): Promise<RiderTokenPair> {
    const payload = this.verifyRefresh(refreshToken);
    const sessionId = payload.jti as string;
    const userId = payload.sub as string;

    const session = await this.prisma.user_sessions.findUnique({
      where: { id: sessionId },
    });
    if (!session || session.user_id !== userId) {
      throw new UnauthorizedException('Sesión no válida o expirada');
    }
    if (session.revoked_at) {
      await this.prisma.user_sessions.updateMany({
        where: { user_id: userId, revoked_at: null },
        data: { revoked_at: new Date() },
      });
      throw new UnauthorizedException('Sesión revocada');
    }
    if (session.expires_at <= new Date()) {
      throw new UnauthorizedException('Sesión no válida o expirada');
    }
    if (!this.hashMatches(session.refresh_token_hash, refreshToken)) {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }

    // Re-derive the rider from the database: a paused/suspended rider or a
    // revoked role must stop the session even though the token is still valid.
    const user = await this.prisma.users.findUnique({
      where: { id: userId },
      include: {
        user_roles: { include: { roles: true } },
        rider_profiles: true,
      },
    });
    const isRider = user?.user_roles.some((ur) => ur.roles?.code === 'rider');
    const profile = user?.rider_profiles;
    if (
      !user ||
      user.status !== 'active' ||
      !isRider ||
      !profile ||
      profile.status !== 'active' ||
      profile.id !== payload.rider_profile_id
    ) {
      throw new UnauthorizedException('Tu cuenta de repartidor no está activa');
    }

    const newSessionId = crypto.randomUUID();
    const tokens = await this.signPair(
      { userId: user.id, email: user.email, riderProfileId: profile.id },
      newSessionId,
    );
    await this.prisma.$transaction(async (tx) => {
      const revoked = await tx.user_sessions.updateMany({
        where: {
          id: session.id,
          revoked_at: null,
          expires_at: { gt: new Date() },
        },
        data: { revoked_at: new Date() },
      });
      if (revoked.count !== 1) {
        throw new UnauthorizedException('Sesión no válida o expirada');
      }
      await tx.user_sessions.create({
        data: this.sessionData(newSessionId, user.id, tokens.refresh_token),
      });
    });
    return tokens;
  }

  /**
   * Revokes only the session behind [refreshToken]. Idempotent: an invalid,
   * expired, or already-revoked token is a no-op so logout always succeeds
   * on the client.
   */
  async revoke(refreshToken: string): Promise<void> {
    let payload: RiderRefreshPayload;
    try {
      payload = this.verifyRefresh(refreshToken);
    } catch {
      return;
    }
    const session = await this.prisma.user_sessions.findUnique({
      where: { id: payload.jti as string },
      select: { id: true, user_id: true, refresh_token_hash: true },
    });
    if (
      !session ||
      session.user_id !== payload.sub ||
      !this.hashMatches(session.refresh_token_hash, refreshToken)
    ) {
      return;
    }
    await this.prisma.user_sessions.updateMany({
      where: { id: session.id, revoked_at: null },
      data: { revoked_at: new Date() },
    });
  }

  private verifyRefresh(refreshToken: string): RiderRefreshPayload {
    let payload: RiderRefreshPayload;
    try {
      payload = this.jwtService.verify<RiderRefreshPayload>(refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }
    if (
      payload.scope !== RIDER_SCOPE ||
      typeof payload.jti !== 'string' ||
      typeof payload.sub !== 'string' ||
      typeof payload.rider_profile_id !== 'string'
    ) {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }
    return payload;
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

  private hashMatches(storedHash: string, token: string): boolean {
    const expected = Buffer.from(storedHash, 'utf8');
    const provided = Buffer.from(this.hash(token), 'utf8');
    return (
      expected.length === provided.length &&
      crypto.timingSafeEqual(expected, provided)
    );
  }
}
