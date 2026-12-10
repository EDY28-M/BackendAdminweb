import { ForbiddenException } from '@nestjs/common';
import { order_status_type } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RidersPortalService, startOfLimaDay } from './riders-portal.service';

const USER_ID = 'user-1';
const PROFILE_ID = 'profile-1';

interface FindManyArgs {
  where: Record<string, unknown>;
  select: Record<string, unknown>;
}

function buildService() {
  const prisma = {
    rider_profiles: { findUnique: jest.fn() },
    orders: {
      aggregate: jest.fn(),
      findMany: jest
        .fn<Promise<unknown[]>, [FindManyArgs]>()
        .mockResolvedValue([]),
    },
  };
  return {
    prisma,
    service: new RidersPortalService(prisma as unknown as PrismaService),
  };
}

describe('startOfLimaDay', () => {
  it('returns Lima midnight (05:00 UTC) for a mid-day instant', () => {
    expect(startOfLimaDay(new Date('2026-12-09T18:30:00Z')).toISOString()).toBe(
      '2026-12-09T05:00:00.000Z',
    );
  });

  it('keeps the previous Lima day before 05:00 UTC', () => {
    expect(startOfLimaDay(new Date('2026-12-10T03:59:00Z')).toISOString()).toBe(
      '2026-12-09T05:00:00.000Z',
    );
  });
});

describe('RidersPortalService', () => {
  it('builds the profile with numeric today totals scoped to delivered orders', async () => {
    const { prisma, service } = buildService();
    prisma.rider_profiles.findUnique.mockResolvedValue({
      id: PROFILE_ID,
      user_id: USER_ID,
      vehicle_type: 'moto',
      vehicle_plate: 'TM-4821',
      rating_avg: { toString: () => '4.80' },
      total_deliveries: 90,
      is_online: true,
      is_available: false,
      users: {
        first_name: 'Jose',
        last_name: 'Tello',
        email: 'rider.jose@fastgo.pe',
        phone_e164: null,
        photo_url: null,
      },
    });
    prisma.orders.aggregate.mockResolvedValue({
      _count: { _all: 3 },
      _sum: { delivery_fee_amount: '15.50', tip_amount: null },
    });

    const profile = await service.profile(
      USER_ID,
      PROFILE_ID,
      new Date('2026-12-09T18:30:00Z'),
    );

    expect(profile).toMatchObject({
      first_name: 'Jose',
      rating_avg: 4.8,
      is_online: true,
      is_available: false,
      today: { deliveries: 3, delivery_fees_amount: 15.5, tips_amount: 0 },
    });
    expect(prisma.orders.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          rider_user_id: USER_ID,
          status: order_status_type.delivered,
          delivered_at: { gte: new Date('2026-12-09T05:00:00.000Z') },
        },
      }),
    );
  });

  it('rejects a profile id that belongs to another user', async () => {
    const { prisma, service } = buildService();
    prisma.rider_profiles.findUnique.mockResolvedValue({
      id: PROFILE_ID,
      user_id: 'someone-else',
    });
    await expect(service.profile(USER_ID, PROFILE_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('never exposes customer identity or exact drop-off in the shared pool', async () => {
    const { prisma, service } = buildService();
    await service.available(20);

    const args = prisma.orders.findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      status: order_status_type.ready_for_pickup,
      rider_user_id: null,
    });
    expect(args.select.customer_name_snapshot).toBeUndefined();
    expect(args.select.customer_phone_snapshot).toBeUndefined();
    expect(args.select.notes).toBeUndefined();
    expect(args.select.addresses).toEqual({
      select: { district: true, city: true },
    });
  });

  it('scopes active and history lists to the calling rider', async () => {
    const { prisma, service } = buildService();
    await service.active(USER_ID, 10);
    await service.history(USER_ID, 10);

    const [activeArgs] = prisma.orders.findMany.mock.calls[0];
    const [historyArgs] = prisma.orders.findMany.mock.calls[1];
    expect(activeArgs.where.rider_user_id).toBe(USER_ID);
    expect(activeArgs.select.customer_phone_snapshot).toBe(true);
    expect(historyArgs.where).toEqual({
      rider_user_id: USER_ID,
      status: {
        in: [order_status_type.delivered, order_status_type.returned_to_store],
      },
    });
  });
});
