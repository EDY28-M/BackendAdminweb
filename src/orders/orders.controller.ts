import {
  Controller,
  Get,
  Param,
  Patch,
  Body,
  UseGuards,
  Request,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { OrderStatusService } from './order-status.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { AssignRiderDto } from './dto/assign-rider.dto';
import { order_status_type } from '@prisma/client';

interface RequestWithUser {
  user: { id: string };
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('platform')
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly orderStatusService: OrderStatusService,
  ) {}

  @Get()
  findAll() {
    return this.ordersService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.ordersService.findOne(id);
  }

  @Patch(':id/status')
  updateStatus(
    @Request() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.orderStatusService.transition(
      id,
      dto.status,
      { userId: req.user.id, source: 'admin' },
      { notes: dto.notes },
    );
  }

  @Patch(':id/assign-rider')
  assignRider(
    @Request() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: AssignRiderDto,
  ) {
    return this.orderStatusService.transition(
      id,
      order_status_type.rider_assigned,
      { userId: req.user.id, source: 'admin' },
      { riderUserId: dto.rider_user_id },
    );
  }
}
