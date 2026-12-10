import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { corsOriginValidator } from '../common/cors';

export interface OrderStatusChangedPayload {
  event_id?: string;
  order_id: string;
  order_code: string;
  status: string;
  previous_status: string | null;
  source: string;
  store_id: string;
  merchant_id: string | null;
  customer_user_id: string;
  rider_user_id: string | null;
  changed_at: string;
  notes: string | null;
}

interface ConnectedIdentity {
  userId: string;
  isAdmin: boolean;
  merchantId: string | null;
  riderProfileId: string | null;
}

interface VerifiedJwtPayload {
  sub: string;
  merchant_id?: string;
  rider_profile_id?: string;
  [key: string]: unknown;
}

@WebSocketGateway({
  cors: {
    origin: corsOriginValidator,
    credentials: true,
  },
})
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(EventsGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token = client.handshake.auth?.token as string | undefined;

      if (!token) {
        this.logger.warn(
          `Socket ${client.id} missing auth token, disconnecting`,
        );
        client.disconnect(true);
        return;
      }

      const identity = await this.authenticate(token);

      await client.join(`user_${identity.userId}`);
      if (identity.isAdmin) {
        await client.join('admin_room');
      }
      if (identity.merchantId) {
        await client.join(`merchant_${identity.merchantId}`);
      }
      if (identity.riderProfileId) {
        await client.join('riders_pool_room');
      }

      this.logger.log(
        `[BackendAdmin] Socket connected: ${client.id} (user ${identity.userId})`,
      );
    } catch (err) {
      this.logger.warn(
        `Socket ${client.id} connection failed, disconnecting: ${
          (err as Error).message
        }`,
      );
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`[BackendAdmin] Socket disconnected: ${client.id}`);
  }

  // Re-derives identity the same way JwtStrategy.validate() does in this repo: the token is
  // verified with this backend's own JWT secret, then the user + roles are re-fetched from the
  // DB (never trusted purely from the claims) to confirm the account is still active and to
  // determine admin/platform membership. merchant_id / rider_profile_id are carried straight
  // from the verified payload, exactly as JwtStrategy.validate() does.
  private async authenticate(token: string): Promise<ConnectedIdentity> {
    const payload = this.jwtService.verify<VerifiedJwtPayload>(token);

    const user = await this.prisma.users.findUnique({
      where: { id: payload.sub },
      include: { user_roles: { include: { roles: true } } },
    });

    if (!user) {
      throw new Error('User not found');
    }
    if (user.status !== 'active') {
      throw new Error('User account is not active');
    }

    const isAdmin = user.user_roles.some(
      (userRole) => userRole.roles?.code === 'admin',
    );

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
        throw new Error('Merchant profile is not active');
      }
    }

    if (payload.rider_profile_id) {
      const rider = await this.prisma.rider_profiles.findUnique({
        where: { id: payload.rider_profile_id },
        select: { status: true, user_id: true },
      });
      if (!rider || rider.user_id !== user.id || rider.status !== 'active') {
        throw new Error('Rider profile is not active');
      }
    }

    return {
      userId: user.id,
      isAdmin,
      merchantId: payload.merchant_id ?? null,
      riderProfileId: payload.rider_profile_id ?? null,
    };
  }

  emitOrderStatusChanged(payload: OrderStatusChangedPayload) {
    this.server
      .to(`user_${payload.customer_user_id}`)
      .emit('order_status_changed', payload);

    if (payload.rider_user_id) {
      this.server
        .to(`user_${payload.rider_user_id}`)
        .emit('order_status_changed', payload);
    }

    this.server.to('admin_room').emit('order_status_changed', payload);

    if (payload.merchant_id) {
      this.server
        .to(`merchant_${payload.merchant_id}`)
        .emit('order_status_changed', payload);
    }

    if (
      payload.status === 'ready_for_pickup' ||
      payload.previous_status === 'ready_for_pickup'
    ) {
      this.server.to('riders_pool_room').emit('order_status_changed', payload);
    }
  }
}
