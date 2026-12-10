import {
  Controller,
  Get,
  Param,
  Patch,
  Post,
  ParseUUIDPipe,
  Body,
  Query,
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
import { IsNumber, Min } from 'class-validator';
import { parseQueryLimit } from '../common/pagination';

class ConfirmCashDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  received_amount: number;
}

interface RequestWithUser {
  user: { id: string };
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly orderStatusService: OrderStatusService,
  ) {}

  @Get()
  findAll(@Query('limit') limit?: string) {
    return this.ordersService.findAll(parseQueryLimit(limit));
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.findOne(id);
  }

  @Patch(':id/status')
  updateStatus(
    @Request() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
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
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignRiderDto,
  ) {
    return this.orderStatusService.transition(
      id,
      order_status_type.rider_assigned,
      { userId: req.user.id, source: 'admin' },
      { riderUserId: dto.rider_user_id },
    );
  }

  @Post(':id/payments/:paymentId/confirm-cash')
  confirmCash(
    @Request() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() dto: ConfirmCashDto,
  ) {
    return this.ordersService.confirmCash(
      req.user.id,
      id,
      paymentId,
      dto.received_amount,
    );
  }
}
