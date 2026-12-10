// Canonical order-status transition table. Source of truth — do not edit independently of the matching file in app_backend/src/orders/order-status.constants.ts (see plan: architecture/order-status-flow in Engram).
import { order_status_type } from '@prisma/client';
import type {
  orders,
  fulfillment_status_type,
  delivery_status_type,
} from '@prisma/client';

export type StatusChangeSource =
  | 'system'
  | 'customer'
  | 'store'
  | 'rider'
  | 'admin';

export interface OrderStatusTransitionRule {
  to: order_status_type;
  actors: StatusChangeSource[];
  requiresAssignedRider?: boolean;
}

// Rows whose "allowed source(s)" in the spec is admin-only get `actors: []` — the row still
// exists for that `from` status, so the generic admin override in `isTransitionAllowed` can use
// it, but no non-admin actor can. Terminal statuses (delivered, rejected_by_store, cancelled,
// returned_to_store) have no outgoing rows at all — not even for admin.
export const ORDER_STATUS_TRANSITIONS: Record<
  order_status_type,
  OrderStatusTransitionRule[]
> = {
  [order_status_type.created]: [
    { to: order_status_type.pending_store_acceptance, actors: ['system'] },
  ],
  [order_status_type.pending_store_acceptance]: [
    { to: order_status_type.accepted_by_store, actors: ['store'] },
    { to: order_status_type.rejected_by_store, actors: ['store'] },
    { to: order_status_type.cancelled, actors: ['customer'] },
  ],
  [order_status_type.accepted_by_store]: [
    { to: order_status_type.preparing, actors: ['store'] },
    { to: order_status_type.cancelled, actors: ['store', 'customer'] },
  ],
  [order_status_type.preparing]: [
    { to: order_status_type.ready_for_pickup, actors: ['store'] },
    { to: order_status_type.cancelled, actors: ['store'] },
  ],
  [order_status_type.ready_for_pickup]: [
    { to: order_status_type.rider_assigned, actors: ['rider'] },
    { to: order_status_type.cancelled, actors: [] },
  ],
  [order_status_type.rider_assigned]: [
    {
      to: order_status_type.picked_up,
      actors: ['rider'],
      requiresAssignedRider: true,
    },
    {
      to: order_status_type.ready_for_pickup,
      actors: ['rider'],
      requiresAssignedRider: true,
    },
    { to: order_status_type.cancelled, actors: [] },
  ],
  [order_status_type.picked_up]: [
    {
      to: order_status_type.on_the_way,
      actors: ['rider'],
      requiresAssignedRider: true,
    },
  ],
  [order_status_type.on_the_way]: [
    {
      to: order_status_type.delivered,
      actors: ['rider'],
      requiresAssignedRider: true,
    },
    {
      to: order_status_type.failed_delivery,
      actors: ['rider'],
      requiresAssignedRider: true,
    },
    {
      to: order_status_type.returned_to_store,
      actors: ['rider'],
      requiresAssignedRider: true,
    },
  ],
  [order_status_type.failed_delivery]: [
    {
      to: order_status_type.on_the_way,
      actors: ['rider'],
      requiresAssignedRider: true,
    },
    {
      to: order_status_type.returned_to_store,
      actors: ['rider'],
      requiresAssignedRider: true,
    },
  ],
  [order_status_type.rejected_by_store]: [],
  [order_status_type.delivered]: [],
  [order_status_type.cancelled]: [],
  [order_status_type.returned_to_store]: [],
};

/**
 * Whether `actorUserId` is the rider currently assigned to the order. Both being `null` (no
 * authenticated actor, no rider assigned yet) must NOT count as a match — that would let an
 * unauthenticated/system actor slip through a `requiresAssignedRider` gate on an unassigned
 * order.
 */
export function isRiderAssignedToOrder(
  orderRiderUserId: string | null,
  actorUserId: string | null,
): boolean {
  return orderRiderUserId !== null && orderRiderUserId === actorUserId;
}

/**
 * Pure predicate — the single source of truth for whether a status change is allowed.
 * `admin` bypasses the actor restriction on a row that exists for `from`, but never bypasses
 * the table shape itself (a terminal `from` has no rows, so admin gets `false` there too).
 */
export function isTransitionAllowed(
  from: order_status_type,
  to: order_status_type,
  source: string,
  opts?: { isAssignedRider?: boolean },
): boolean {
  const rules = ORDER_STATUS_TRANSITIONS[from];
  if (!rules || rules.length === 0) return false;

  const rule = rules.find((r) => r.to === to);
  if (!rule) return false;

  if (source === 'admin') return true;

  if (!rule.actors.includes(source as StatusChangeSource)) return false;

  if (
    rule.requiresAssignedRider &&
    source === 'rider' &&
    !opts?.isAssignedRider
  ) {
    return false;
  }

  return true;
}

export const STATUS_TO_FULFILLMENT: Record<
  order_status_type,
  fulfillment_status_type
> = {
  [order_status_type.created]: 'pending',
  [order_status_type.pending_store_acceptance]: 'pending',
  [order_status_type.accepted_by_store]: 'preparing',
  [order_status_type.preparing]: 'preparing',
  [order_status_type.ready_for_pickup]: 'ready_for_pickup',
  [order_status_type.rider_assigned]: 'rider_assigned',
  [order_status_type.picked_up]: 'picked_up',
  [order_status_type.on_the_way]: 'on_the_way',
  [order_status_type.delivered]: 'delivered',
  [order_status_type.cancelled]: 'cancelled',
  [order_status_type.rejected_by_store]: 'cancelled',
  [order_status_type.failed_delivery]: 'failed',
  [order_status_type.returned_to_store]: 'failed',
};

export const STATUS_TO_DELIVERY_STATUS: Record<
  order_status_type,
  delivery_status_type | null
> = {
  [order_status_type.created]: 'pending_assignment',
  [order_status_type.pending_store_acceptance]: 'pending_assignment',
  [order_status_type.accepted_by_store]: 'pending_assignment',
  [order_status_type.preparing]: 'pending_assignment',
  [order_status_type.ready_for_pickup]: 'pending_assignment',
  [order_status_type.rider_assigned]: 'assigned',
  [order_status_type.picked_up]: 'picked_up',
  [order_status_type.on_the_way]: 'on_the_way',
  [order_status_type.delivered]: 'delivered',
  [order_status_type.failed_delivery]: 'failed',
  [order_status_type.returned_to_store]: 'returned',
  [order_status_type.cancelled]: 'failed',
  [order_status_type.rejected_by_store]: 'failed',
};

// rejected_by_store reuses cancelled_at — the orders table has no separate rejected_at column.
export const STATUS_TIMESTAMP_FIELD: Partial<
  Record<order_status_type, keyof orders>
> = {
  [order_status_type.accepted_by_store]: 'accepted_at',
  [order_status_type.preparing]: 'preparing_at',
  [order_status_type.ready_for_pickup]: 'ready_for_pickup_at',
  [order_status_type.rider_assigned]: 'rider_assigned_at',
  [order_status_type.picked_up]: 'picked_up_at',
  [order_status_type.delivered]: 'delivered_at',
  [order_status_type.cancelled]: 'cancelled_at',
  [order_status_type.rejected_by_store]: 'cancelled_at',
};
