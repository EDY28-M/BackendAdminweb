import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  UseGuards,
  Request,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrderStatusService } from '../orders/order-status.service';
import { order_status_type } from '@prisma/client';
import { RiderOrderActionDto } from './dto/rider-order-action.dto';

interface RequestWithRiderUser {
  user: { id: string; rider_profile_id?: string };
}

const AVAILABLE_ORDERS_INCLUDE = {
  stores: true,
  store_branches: true,
  addresses: true,
} as const;

@UseGuards(JwtAuthGuard)
@Controller('rider')
export class RidersPortalController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orderStatusService: OrderStatusService,
  ) {}

  @Get('orders/available')
  getAvailableOrders(@Request() req: RequestWithRiderUser) {
    if (!req.user?.rider_profile_id) {
      throw new ForbiddenException(
        'No tienes un perfil de repartidor asociado',
      );
    }
    return this.prisma.orders.findMany({
      where: {
        status: order_status_type.ready_for_pickup,
        rider_user_id: null,
      },
      orderBy: { ready_for_pickup_at: 'asc' },
      include: AVAILABLE_ORDERS_INCLUDE,
    });
  }

  @Get('orders/active')
  getActiveOrders(@Request() req: RequestWithRiderUser) {
    if (!req.user?.rider_profile_id) {
      throw new ForbiddenException(
        'No tienes un perfil de repartidor asociado',
      );
    }
    return this.prisma.orders.findMany({
      where: {
        rider_user_id: req.user.id,
        status: {
          in: [
            order_status_type.rider_assigned,
            order_status_type.picked_up,
            order_status_type.on_the_way,
            // Still the rider's responsibility: they must retry or return it to the store.
            order_status_type.failed_delivery,
          ],
        },
      },
      include: AVAILABLE_ORDERS_INCLUDE,
    });
  }

  @Post('orders/:id/accept')
  acceptOrder(@Request() req: RequestWithRiderUser, @Param('id') id: string) {
    if (!req.user?.rider_profile_id) {
      throw new ForbiddenException(
        'No tienes un perfil de repartidor asociado',
      );
    }
    return this.orderStatusService.transition(
      id,
      order_status_type.rider_assigned,
      { userId: req.user.id, source: 'rider' },
      { riderUserId: req.user.id },
    );
  }

  @Post('orders/:id/reject')
  rejectOrder(@Request() req: RequestWithRiderUser, @Param('id') id: string) {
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
    @Param('id') id: string,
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
