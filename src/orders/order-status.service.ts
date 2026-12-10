import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma, order_status_type } from '@prisma/client';
import type { orders } from '@prisma/client';
import {
  ORDER_STATUS_TRANSITIONS,
  STATUS_TIMESTAMP_FIELD,
  STATUS_TO_DELIVERY_STATUS,
  STATUS_TO_FULFILLMENT,
  StatusChangeSource,
  isRiderAssignedToOrder,
  isTransitionAllowed,
} from './order-status.constants';

type DeliveryTimestampField =
  | 'assigned_at'
  | 'picked_up_at'
  | 'delivered_at'
  | 'failed_at';

// deliveries has no timestamp column for on_the_way / returned_to_store — those are skipped on
// purpose, there is nowhere to write them.
const DELIVERY_TIMESTAMP_FIELD: Partial<
  Record<order_status_type, DeliveryTimestampField>
> = {
  [order_status_type.rider_assigned]: 'assigned_at',
  [order_status_type.picked_up]: 'picked_up_at',
  [order_status_type.delivered]: 'delivered_at',
  [order_status_type.failed_delivery]: 'failed_at',
  [order_status_type.cancelled]: 'failed_at',
  [order_status_type.rejected_by_store]: 'failed_at',
};

export interface OrderStatusActor {
  userId: string | null;
  source: StatusChangeSource;
}

export interface OrderStatusTransitionOptions {
  notes?: string;
  riderUserId?: string;
}

@Injectable()
export class OrderStatusService {
  constructor(private prisma: PrismaService) {}

  async transition(
    orderId: string,
    toStatus: order_status_type,
    actor: OrderStatusActor,
    opts?: OrderStatusTransitionOptions,
  ): Promise<orders> {
    if (toStatus === order_status_type.rider_assigned && !opts?.riderUserId) {
      throw new BadRequestException(
        'riderUserId es requerido para asignar un rider',
      );
    }

    const current = await this.prisma.orders.findUnique({
      where: { id: orderId },
      include: { deliveries: true },
    });
    if (!current) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }

    const fromStatus = current.status;
    const isAssignedRider =
      actor.source === 'rider' &&
      isRiderAssignedToOrder(current.rider_user_id, actor.userId);

    const allowed = isTransitionAllowed(fromStatus, toStatus, actor.source, {
      isAssignedRider,
    });

    if (!allowed) {
      const rule = ORDER_STATUS_TRANSITIONS[fromStatus]?.find(
        (r) => r.to === toStatus,
      );
      if (
        actor.source === 'rider' &&
        rule?.requiresAssignedRider &&
        !isAssignedRider
      ) {
        throw new ForbiddenException(
          `Rider ${actor.userId ?? '(unknown)'} is not the assigned rider for order ${orderId}`,
        );
      }
      throw new BadRequestException(
        `Transition from '${fromStatus}' to '${toStatus}' is not allowed for source '${actor.source}'`,
      );
    }

    // Resolve + validate the rider's profile BEFORE opening the transaction — avoids an extra
    // query inside the transaction that isn't strictly needed there.
    let riderProfileId: string | undefined;
    if (toStatus === order_status_type.rider_assigned && opts?.riderUserId) {
      const riderProfile = await this.prisma.rider_profiles.findUnique({
        where: { user_id: opts.riderUserId },
      });
      if (!riderProfile) {
        throw new BadRequestException(
          `No rider profile found for user ${opts.riderUserId}`,
        );
      }
      // Only active riders may receive assignments, matching rider login, JwtStrategy, and EventsGateway.
      if (riderProfile.status !== 'active') {
        throw new BadRequestException('El repartidor no está disponible');
      }
      riderProfileId = riderProfile.id;
    }

    const isUnassign =
      toStatus === order_status_type.ready_for_pickup &&
      fromStatus === order_status_type.rider_assigned;
    const isTerminalCancel =
      toStatus === order_status_type.cancelled ||
      toStatus === order_status_type.rejected_by_store;

    let updatedOrder: orders;
    try {
      updatedOrder = await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const orderUpdateData: Record<string, unknown> = {
          status: toStatus,
          fulfillment_status: STATUS_TO_FULFILLMENT[toStatus],
          updated_at: now,
        };

        // Don't re-stamp ready_for_pickup_at on the rider_assigned -> ready_for_pickup
        // un-assign path — that timestamp already recorded the first time the order became
        // ready and is used to measure time-to-assignment.
        const timestampField = isUnassign
          ? undefined
          : STATUS_TIMESTAMP_FIELD[toStatus];
        if (timestampField) {
          orderUpdateData[timestampField] = now;
        }

        if (
          toStatus === order_status_type.rider_assigned &&
          opts?.riderUserId
        ) {
          orderUpdateData.rider_user_id = opts.riderUserId;
        }
        if (isUnassign) {
          orderUpdateData.rider_user_id = null;
        }

        if (toStatus === order_status_type.cancelled) {
          orderUpdateData.cancellation_reason = opts?.notes ?? null;
          // NOTE: `orders` has no `cancelled_by_user_id` column in this schema — the actor is
          // still captured via order_status_history.changed_by_user_id below.
        }

        // Guard the write with the status we validated against: if another writer already
        // moved the order off `fromStatus` between our read and this write, Prisma throws
        // P2025 ("Record to update not found") instead of silently clobbering a newer state.
        // We also reuse this update's own returned row as the final result, instead of doing a
        // redundant re-fetch afterward.
        const updated = await tx.orders.update({
          where: { id: orderId, status: fromStatus },
          data: orderUpdateData as Prisma.ordersUpdateInput,
          include: { deliveries: true },
        });

        const deliveryStatus = STATUS_TO_DELIVERY_STATUS[toStatus];
        if (deliveryStatus !== null && current.deliveries) {
          const deliveryUpdateData: Record<string, unknown> = {
            status: deliveryStatus,
            updated_at: now,
          };

          if (riderProfileId) {
            deliveryUpdateData.rider_profile_id = riderProfileId;
          }
          if (isUnassign || isTerminalCancel) {
            deliveryUpdateData.rider_profile_id = null;
          }
          if (isTerminalCancel && opts?.notes) {
            deliveryUpdateData.failure_reason = opts.notes;
          }

          const deliveryTimestampField = DELIVERY_TIMESTAMP_FIELD[toStatus];
          if (deliveryTimestampField) {
            deliveryUpdateData[deliveryTimestampField] = now;
          }

          updated.deliveries = await tx.deliveries.update({
            where: { order_id: orderId },
            data: deliveryUpdateData as Prisma.deliveriesUpdateInput,
          });
        }

        if (toStatus === order_status_type.delivered) {
          const deliveredRiderProfileId =
            updated.deliveries?.rider_profile_id ??
            current.deliveries?.rider_profile_id;
          if (deliveredRiderProfileId) {
            await tx.rider_profiles.update({
              where: { id: deliveredRiderProfileId },
              data: {
                total_deliveries: { increment: 1 },
                updated_at: now,
              },
            });
          } else if (updated.rider_user_id) {
            await tx.rider_profiles.updateMany({
              where: { user_id: updated.rider_user_id },
              data: {
                total_deliveries: { increment: 1 },
                updated_at: now,
              },
            });
          }
        }

        await tx.order_status_history.create({
          data: {
            order_id: orderId,
            old_status: fromStatus,
            new_status: toStatus,
            changed_by_user_id: actor.userId,
            source: actor.source,
            notes: opts?.notes ?? null,
          },
        });

        return updated;
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2025'
      ) {
        throw new ConflictException(
          `Order ${orderId} was modified concurrently (expected status '${fromStatus}') — please retry`,
        );
      }
      throw err;
    }

    // The shared database enqueues the status history event transactionally.
    return updatedOrder;
  }
}
