import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma, order_status_type } from '@prisma/client';
import type { orders } from '@prisma/client';
import {
  EventsGateway,
  OrderStatusChangedPayload,
} from '../events/events.gateway';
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
  private readonly logger = new Logger(OrderStatusService.name);

  constructor(
    private prisma: PrismaService,
    private eventsGateway: EventsGateway,
    private configService: ConfigService,
  ) {}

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
      // Whitelist, matching the same rule as rider login: pending_review
      // (not yet approved), suspended and rejected riders can't receive
      // an assignment, only active/paused.
      if (
        riderProfile.status !== 'active' &&
        riderProfile.status !== 'paused'
      ) {
        throw new BadRequestException('El repartidor no está disponible');
      }
      riderProfileId = riderProfile.id;
    }

    const isUnassign =
      toStatus === order_status_type.ready_for_pickup &&
      fromStatus === order_status_type.rider_assigned;

    let updatedOrder: orders;
    try {
      updatedOrder = await this.prisma.$transaction(async (tx) => {
        const orderUpdateData: Record<string, unknown> = {
          status: toStatus,
          fulfillment_status: STATUS_TO_FULFILLMENT[toStatus],
        };

        // Don't re-stamp ready_for_pickup_at on the rider_assigned -> ready_for_pickup
        // un-assign path — that timestamp already recorded the first time the order became
        // ready and is used to measure time-to-assignment.
        const timestampField = isUnassign
          ? undefined
          : STATUS_TIMESTAMP_FIELD[toStatus];
        if (timestampField) {
          orderUpdateData[timestampField] = new Date();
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
          };

          if (riderProfileId) {
            deliveryUpdateData.rider_profile_id = riderProfileId;
          }
          if (isUnassign) {
            deliveryUpdateData.rider_profile_id = null;
          }

          const deliveryTimestampField = DELIVERY_TIMESTAMP_FIELD[toStatus];
          if (deliveryTimestampField) {
            deliveryUpdateData[deliveryTimestampField] = new Date();
          }

          updated.deliveries = await tx.deliveries.update({
            where: { order_id: orderId },
            data: deliveryUpdateData as Prisma.deliveriesUpdateInput,
          });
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

    // Fire-and-forget: a slow or down peer backend must not add latency to the HTTP response.
    // notify() never rejects — every failure is caught and logged inside it.
    void this.notify(updatedOrder, fromStatus, actor, opts?.notes);

    return updatedOrder;
  }

  private async notify(
    updatedOrder: orders,
    fromStatus: order_status_type,
    actor: OrderStatusActor,
    notes?: string,
  ): Promise<void> {
    try {
      // `orders` carries store_id but not merchant_id directly — resolve it via the stores
      // relation, same lookup shape MerchantService/RidersPortalController use elsewhere.
      let merchantId: string | null = null;
      const store = await this.prisma.stores.findUnique({
        where: { id: updatedOrder.store_id },
        select: { merchant_id: true },
      });
      merchantId = store?.merchant_id ?? null;

      const payload: OrderStatusChangedPayload = {
        order_id: updatedOrder.id,
        order_code: updatedOrder.order_code,
        status: updatedOrder.status,
        previous_status: fromStatus,
        source: actor.source,
        store_id: updatedOrder.store_id,
        merchant_id: merchantId,
        customer_user_id: updatedOrder.customer_user_id,
        rider_user_id: updatedOrder.rider_user_id,
        changed_at: new Date().toISOString(),
        notes: notes ?? null,
      };

      this.eventsGateway.emitOrderStatusChanged(payload);

      await this.relayToAppBackend(payload);
    } catch (err) {
      // A notification/relay failure must never fail the HTTP response for the status
      // transition itself — log and swallow.
      this.logger.error(
        `Failed to notify order status change for order ${updatedOrder.id}: ${
          (err as Error).message
        }`,
      );
    }
  }

  private async relayToAppBackend(
    payload: OrderStatusChangedPayload,
  ): Promise<void> {
    const baseUrl = this.configService.get<string>('APP_BACKEND_INTERNAL_URL');
    const internalSecret = this.configService.get<string>(
      'INTERNAL_EVENTS_SECRET',
    );

    if (!baseUrl || !internalSecret) {
      this.logger.warn(
        'APP_BACKEND_INTERNAL_URL or INTERNAL_EVENTS_SECRET is not configured — skipping relay to app_backend',
      );
      return;
    }

    try {
      const res = await fetch(
        `${baseUrl}/api/internal/events/order-status-changed`,
        {
          method: 'POST',
          headers: {
            'x-internal-secret': internalSecret,
            'content-type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(2000),
        },
      );
      // fetch only rejects on network errors — a 401/500 from the peer resolves normally.
      if (!res.ok) {
        this.logger.error(
          `Relay to app_backend rejected with HTTP ${res.status}`,
        );
      }
    } catch (err) {
      this.logger.error(
        `Failed to relay order status change to app_backend: ${
          (err as Error).message
        }`,
      );
    }
  }
}
