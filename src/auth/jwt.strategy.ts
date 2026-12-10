import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: any) {
    const user = await this.prisma.users.findUnique({
      where: { id: payload.sub },
      include: { user_roles: { include: { roles: true } } },
    });

    if (!user) {
      throw new UnauthorizedException();
    }

    // Only allow active users
    if (user.status !== 'active') {
      throw new UnauthorizedException('User account is not active');
    }

    if (payload.merchant_id) {
      const merchant = await this.prisma.merchant_profiles.findUnique({
        where: { id: payload.merchant_id },
        select: { status: true, owner_user_id: true },
      });
      if (
        !merchant ||
        merchant.owner_user_id !== user.id ||
        merchant.status !== 'active'
      ) {
        throw new UnauthorizedException('Merchant account is not active');
      }
    }

    if (payload.rider_profile_id) {
      const rider = await this.prisma.rider_profiles.findUnique({
        where: { id: payload.rider_profile_id },
        select: { status: true, user_id: true },
      });
      if (!rider || rider.user_id !== user.id || rider.status !== 'active') {
        throw new UnauthorizedException('Rider account is not active');
      }
    }

    const { password_hash: _passwordHash, ...safeUser } = user;

    return {
      ...safeUser,
      merchant_id: payload.merchant_id,
      rider_profile_id: payload.rider_profile_id,
    };
  }
}
