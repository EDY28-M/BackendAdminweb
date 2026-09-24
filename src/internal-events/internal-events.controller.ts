import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { EventsGateway } from '../events/events.gateway';
import type { OrderStatusChangedPayload } from '../events/events.gateway';
import { InternalSecretGuard } from './internal-secret.guard';

@UseGuards(InternalSecretGuard)
@Controller('internal/events')
export class InternalEventsController {
  constructor(private readonly eventsGateway: EventsGateway) {}

  @Post('order-status-changed')
  orderStatusChanged(@Body() body: OrderStatusChangedPayload) {
    this.eventsGateway.emitOrderStatusChanged(body);
    return { received: true };
  }
}
