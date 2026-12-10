import { ForbiddenException, Injectable } from '@nestjs/common';
import { order_status_type, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const RIDER_ACTIVE_STATUSES: order_status_type[] = [
  order_status_type.rider_assigned,
  order_status_type.picked_up,
  order_status_type.on_the_way,
  // Still the rider's responsibility: they must retry or return it to the store.
  order_status_type.failed_delivery,
];

export const RIDER_HISTORY_STATUSES: order_status_type[] = [
  order_status_type.delivered,
  order_status_type.returned_to_store,
];

/** Peru has no DST: Lima is always UTC-5. */
const LIMA_OFFSET_MS = 5 * 60 * 60 * 1000;

/** Start of the current calendar day in Lima, as a UTC instant. */
export function startOfLimaDay(now: Date): Date {
  const limaWallClock = new Date(now.getTime() - LIMA_OFFSET_MS);
  limaWallClock.setUTCHours(0, 0, 0, 0);
  return new Date(limaWallClock.getTime() + LIMA_OFFSET_MS);
}

const STORE_SELECT = {
  select: { id: true, name: true, logo_url: true },
} as const;

const BRANCH_SELECT = {
  select: {
    id: true,
    name: true,
    phone_e164: true,
    addresses: {
      select: {
        latitude: true,
        longitude: true,
        address_line1: true,
        district: true,
        reference: true,
      },
    },
  },
} as const;

const PAYMENT_SELECT = {
  select: {
    status: true,
    amount: true,
    payment_methods: { select: { code: true, name: true } },
  },
  orderBy: { created_at: 'desc' },
  take: 1,
} as const;

/**
 * Pool offers are visible to every online rider, so they carry no customer
 * identity, phone, notes or exact drop-off point: only the district, the
 * pickup branch (a public business address) and what the trip pays.
 */
const AVAILABLE_ORDER_SELECT = {
  id: true,
  order_code: true,
  status: true,
  total_amount: true,
  delivery_fee_amount: true,
  tip_amount: true,
  ready_for_pickup_at: true,
  stores: STORE_SELECT,
  store_branches: BRANCH_SELECT,
  addresses: { select: { district: true, city: true } },
  deliveries: { select: { distance_km: true, estimated_minutes: true } },
  payments: PAYMENT_SELECT,
  _count: { select: { order_items: true } },
} satisfies Prisma.ordersSelect;

const ACTIVE_ORDER_SELECT = {
  id: true,
  order_code: true,
  status: true,
  total_amount: true,
  delivery_fee_amount: true,
  tip_amount: true,
  notes: true,
  customer_name_snapshot: true,
  customer_phone_snapshot: true,
  ready_for_pickup_at: true,
  rider_assigned_at: true,
  picked_up_at: true,
  stores: STORE_SELECT,
  store_branches: BRANCH_SELECT,
  addresses: {
    select: {
      latitude: true,
      longitude: true,
      address_line1: true,
      address_line2: true,
      district: true,
      city: true,
      reference: true,
      contact_name: true,
      contact_phone: true,
    },
  },
  deliveries: { select: { distance_km: true, estimated_minutes: true } },
  payments: PAYMENT_SELECT,
  order_items: {
    select: {
      id: true,
      item_name_snapshot: true,
      variant_name_snapshot: true,
      qty: true,
      notes: true,
    },
    orderBy: { created_at: 'asc' },
  },
} satisfies Prisma.ordersSelect;

const HISTORY_ORDER_SELECT = {
  id: true,
  order_code: true,
  status: true,
  total_amount: true,
  delivery_fee_amount: true,
  tip_amount: true,
  delivered_at: true,
  updated_at: true,
  stores: STORE_SELECT,
  addresses: { select: { district: true, city: true } },
} satisfies Prisma.ordersSelect;

@Injectable()
export class RidersPortalService {
  constructor(private readonly prisma: PrismaService) {}

  async profile(userId: string, riderProfileId: string, now = new Date()) {
    const rider = await this.prisma.rider_profiles.findUnique({
      where: { id: riderProfileId },
      select: {
        id: true,
        user_id: true,
        vehicle_type: true,
        vehicle_plate: true,
        rating_avg: true,
        total_deliveries: true,
        is_online: true,
        is_available: true,
        users: {
          select: {
            first_name: true,
            last_name: true,
            email: true,
            phone_e164: true,
            photo_url: true,
          },
        },
      },
    });
    if (!rider || rider.user_id !== userId) {
      throw new ForbiddenException(
        'No tienes un perfil de repartidor asociado',
      );
    }

    const today = await this.prisma.orders.aggregate({
      where: {
        rider_user_id: userId,
        status: order_status_type.delivered,
        delivered_at: { gte: startOfLimaDay(now) },
      },
      _count: { _all: true },
      _sum: { delivery_fee_amount: true, tip_amount: true },
    });

    return {
      user_id: userId,
      rider_profile_id: rider.id,
      first_name: rider.users.first_name,
      last_name: rider.users.last_name,
      email: rider.users.email,
      phone_e164: rider.users.phone_e164,
      photo_url: rider.users.photo_url,
      vehicle_type: rider.vehicle_type,
      vehicle_plate: rider.vehicle_plate,
      rating_avg: rider.rating_avg === null ? null : Number(rider.rating_avg),
      total_deliveries: rider.total_deliveries,
      is_online: rider.is_online,
      is_available: rider.is_available,
      today: {
        deliveries: today._count._all,
        delivery_fees_amount: Number(today._sum.delivery_fee_amount ?? 0),
        tips_amount: Number(today._sum.tip_amount ?? 0),
      },
    };
  }

  available(take: number) {
    return this.prisma.orders.findMany({
      where: {
        status: order_status_type.ready_for_pickup,
        rider_user_id: null,
      },
      orderBy: [{ ready_for_pickup_at: 'asc' }, { id: 'asc' }],
      select: AVAILABLE_ORDER_SELECT,
      take,
    });
  }

  active(userId: string, take: number) {
    return this.prisma.orders.findMany({
      where: { rider_user_id: userId, status: { in: RIDER_ACTIVE_STATUSES } },
      orderBy: [{ rider_assigned_at: 'asc' }, { id: 'asc' }],
      select: ACTIVE_ORDER_SELECT,
      take,
    });
  }

  history(userId: string, take: number) {
    return this.prisma.orders.findMany({
      where: { rider_user_id: userId, status: { in: RIDER_HISTORY_STATUSES } },
      orderBy: [{ updated_at: 'desc' }, { id: 'desc' }],
      select: HISTORY_ORDER_SELECT,
      take,
    });
  }
}
