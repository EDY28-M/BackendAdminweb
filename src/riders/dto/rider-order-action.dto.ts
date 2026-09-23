import { IsIn } from 'class-validator';
import { order_status_type } from '@prisma/client';

// Strict subset of order_status_type a rider is allowed to self-report through
// PATCH /rider/orders/:id/status. This is defense in depth on top of
// OrderStatusService's own transition table — a rider can never even construct
// a request that attempts e.g. 'cancelled' or 'accepted_by_store' here.
const RIDER_TRANSITION_STATUSES = [
  order_status_type.picked_up,
  order_status_type.on_the_way,
  order_status_type.delivered,
  order_status_type.failed_delivery,
  order_status_type.returned_to_store,
] as const;

export class RiderOrderActionDto {
  @IsIn(RIDER_TRANSITION_STATUSES)
  status: order_status_type;
}
