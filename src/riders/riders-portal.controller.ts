import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  ParseUUIDPipe,
  Body,
  Query,
  UseGuards,
  Request,
  ForbiddenException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrderStatusService } from '../orders/order-status.service';
import { order_status_type } from '@prisma/client';
import { RiderOrderActionDto } from './dto/rider-order-action.dto';
import {
  RiderLocationDto,
  RiderAvailabilityDto,
} from './dto/rider-location.dto';
import { ConfigService } from '@nestjs/config';
import { RateLimit, RateLimitGuard } from '../common/guards/rate-limit.guard';
import { parseQueryLimit } from '../common/pagination';
import { RidersPortalService } from './riders-portal.service';

interface RequestWithRiderUser {
  user: { id: string; rider_profile_id?: string };
}

@UseGuards(JwtAuthGuard)
@Controller('rider')
export class RidersPortalController {
  constructor(
    private readonly orderStatusService: OrderStatusService,
    private readonly config: ConfigService,
    private readonly portal: RidersPortalService,
  ) {}

  private riderProfileId(req: RequestWithRiderUser): string {
    const riderProfileId = req.user?.rider_profile_id;
    if (!riderProfileId) {
      throw new ForbiddenException(
        'No tienes un perfil de repartidor asociado',
      );
    }
    return riderProfileId;
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 30, windowMs: 60_000 })
  @Patch('location')
  updateLocation(
    @Request() req: RequestWithRiderUser,
    @Body() dto: RiderLocationDto,
  ) {
    return this.relay(req, 'location', dto);
  }

  @Patch('availability')
  updateAvailability(
    @Request() req: RequestWithRiderUser,
    @Body() dto: RiderAvailabilityDto,
  ) {
    return this.relay(req, 'availability', dto);
  }

  private async relay(
    req: RequestWithRiderUser,
    action: 'location' | 'availability',
    dto: RiderLocationDto | RiderAvailabilityDto,
  ) {
    this.riderProfileId(req);
    const url = this.config.get<string>('APP_BACKEND_INTERNAL_URL');
    const secret = this.config.get<string>('INTERNAL_EVENTS_SECRET');
    if (!url || !secret)
      throw new ServiceUnavailableException(
        'Servicio de ubicación no configurado',
      );
    let response: Response;
    try {
      response = await fetch(`${url}/api/internal/riders/${action}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-internal-secret': secret,
        },
        body: JSON.stringify({ ...dto, actor_id: req.user.id }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new ServiceUnavailableException(
        'Servicio de ubicación no disponible',
      );
    }

    const rawText = await response.text();
    let body: { message?: string; data?: unknown } | null = null;
    if (rawText) {
      try {
        const parsed: unknown = JSON.parse(rawText);
        if (parsed && typeof parsed === 'object') {
          body = parsed as { message?: string; data?: unknown };
        }
      } catch {
        throw new ServiceUnavailableException(
          'Respuesta inválida del servicio de ubicación',
        );
      }
    }

    if (!response.ok) {
      if (!body || response.status >= 500) {
        throw new ServiceUnavailableException(
          body?.message ?? 'Servicio de ubicación no disponible',
        );
      }
      throw new HttpException(
        body.message ?? 'No se pudo actualizar el repartidor',
        response.status,
      );
    }
    if (!body) {
      throw new ServiceUnavailableException(
        'Respuesta vacía del servicio de ubicación',
      );
    }
    return body.data;
  }

  @Get('me')
  getProfile(@Request() req: RequestWithRiderUser) {
    return this.portal.profile(req.user.id, this.riderProfileId(req));
  }

  @Get('orders/available')
  getAvailableOrders(
    @Request() req: RequestWithRiderUser,
    @Query('limit') limit?: string,
  ) {
    this.riderProfileId(req);
    return this.portal.available(parseQueryLimit(limit));
  }

  @Get('orders/active')
  getActiveOrders(
    @Request() req: RequestWithRiderUser,
    @Query('limit') limit?: string,
  ) {
    this.riderProfileId(req);
    return this.portal.active(req.user.id, parseQueryLimit(limit));
  }

  @Get('orders/history')
  getOrderHistory(
    @Request() req: RequestWithRiderUser,
    @Query('limit') limit?: string,
  ) {
    this.riderProfileId(req);
    return this.portal.history(req.user.id, parseQueryLimit(limit));
  }

  @Post('orders/:id/accept')
  acceptOrder(
    @Request() req: RequestWithRiderUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.riderProfileId(req);
    return this.orderStatusService.transition(
      id,
      order_status_type.rider_assigned,
      { userId: req.user.id, source: 'rider' },
      { riderUserId: req.user.id },
    );
  }

  @Post('orders/:id/reject')
  rejectOrder(
    @Request() req: RequestWithRiderUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    // Ownership is enforced by OrderStatusService.transition itself: the
    // rider_assigned -> ready_for_pickup row has requiresAssignedRider: true,
    // so transition() already throws ForbiddenException when the caller isn't
    // the order's assigned rider. No redundant lookup needed here.
    return this.orderStatusService.transition(
      id,
      order_status_type.ready_for_pickup,
      { userId: req.user.id, source: 'rider' },
    );
  }

  @Patch('orders/:id/status')
  updateOrderStatus(
    @Request() req: RequestWithRiderUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RiderOrderActionDto,
  ) {
    // Same reasoning as reject(): every row a rider can target here
    // (picked_up, on_the_way, delivered, failed_delivery, returned_to_store)
    // has requiresAssignedRider: true in ORDER_STATUS_TRANSITIONS, so
    // transition() already rejects a caller who isn't the assigned rider.
    return this.orderStatusService.transition(id, dto.status, {
      userId: req.user.id,
      source: 'rider',
    });
  }
}
