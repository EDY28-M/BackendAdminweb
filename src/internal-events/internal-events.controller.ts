import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { EventsGateway } from '../events/events.gateway';
import type { OrderStatusChangedPayload } from '../events/events.gateway';
import { InternalSecretGuard } from './internal-secret.guard';

const ORDER_EVENT_SOURCES = [
  'system',
  'customer',
  'store',
  'rider',
  'admin',
] as const;

export class OrderStatusChangedDto implements OrderStatusChangedPayload {
  @IsOptional()
  @IsString()
  event_id?: string;

  @IsString()
  @IsNotEmpty()
  order_id: string;

  @IsString()
  @IsNotEmpty()
  order_code: string;

  @IsString()
  @IsNotEmpty()
  status: string;

  @IsOptional()
  @IsString()
  previous_status: string | null = null;

  @IsIn(ORDER_EVENT_SOURCES)
  source: (typeof ORDER_EVENT_SOURCES)[number];

  @IsString()
  @IsNotEmpty()
  store_id: string;

  @IsOptional()
  @IsString()
  merchant_id: string | null = null;

  @IsString()
  @IsNotEmpty()
  customer_user_id: string;

  @IsOptional()
  @IsString()
  rider_user_id: string | null = null;

  @IsString()
  @IsNotEmpty()
  changed_at: string;

  @IsOptional()
  @IsString()
  notes: string | null = null;
}

@UseGuards(InternalSecretGuard)
@Controller('internal/events')
export class InternalEventsController {
  constructor(private readonly eventsGateway: EventsGateway) {}

  @Post('order-status-changed')
  orderStatusChanged(@Body() body: OrderStatusChangedDto) {
    this.eventsGateway.emitOrderStatusChanged(body);
    return { received: true };
  }
}
