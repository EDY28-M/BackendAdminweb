import { BadRequestException } from '@nestjs/common';
import { order_status_type } from '@prisma/client';
import {
  ORDER_STATUS_TRANSITIONS,
  isRiderAssignedToOrder,
  isTransitionAllowed,
} from './order-status.constants';
import { OrderStatusService } from './order-status.service';
import { PrismaService } from '../prisma/prisma.service';

describe('isTransitionAllowed', () => {
  const TERMINAL_STATUSES = [
    order_status_type.delivered,
    order_status_type.rejected_by_store,
    order_status_type.cancelled,
    order_status_type.returned_to_store,
  ];

  it('allows every valid transition for each of its listed actors', () => {
    for (const from of Object.values(order_status_type)) {
      const rules = ORDER_STATUS_TRANSITIONS[from];
      for (const rule of rules) {
        for (const actor of rule.actors) {
          expect(
            isTransitionAllowed(from, rule.to, actor, {
              isAssignedRider: true,
            }),
          ).toBe(true);
        }
      }
    }
  });

  it('rejects a pair that is not in the table, even for admin', () => {
    expect(
      isTransitionAllowed(
        order_status_type.created,
        order_status_type.delivered,
        'admin',
      ),
    ).toBe(false);
    expect(
      isTransitionAllowed(
        order_status_type.pending_store_acceptance,
        order_status_type.picked_up,
        'admin',
      ),
    ).toBe(false);
  });

  it('rejects a valid pair when the source is not among the allowed actors', () => {
    expect(
      isTransitionAllowed(
        order_status_type.pending_store_acceptance,
        order_status_type.accepted_by_store,
        'customer',
      ),
    ).toBe(false);
    expect(
      isTransitionAllowed(
        order_status_type.created,
        order_status_type.pending_store_acceptance,
        'customer',
      ),
    ).toBe(false);
  });

  it('lets admin perform any from->to pair that exists in the table, regardless of the listed actors', () => {
    // ready_for_pickup -> cancelled and rider_assigned -> cancelled are admin-only rows
    // (actors: []) — admin must still be able to use them.
    expect(
      isTransitionAllowed(
        order_status_type.ready_for_pickup,
        order_status_type.cancelled,
        'admin',
      ),
    ).toBe(true);
    expect(
      isTransitionAllowed(
        order_status_type.rider_assigned,
        order_status_type.cancelled,
        'admin',
      ),
    ).toBe(true);
  });

  it('does not let admin reopen a terminal state — admin bypasses the actor restriction, not the table shape', () => {
    for (const terminal of TERMINAL_STATUSES) {
      expect(ORDER_STATUS_TRANSITIONS[terminal]).toHaveLength(0);
      expect(
        isTransitionAllowed(terminal, order_status_type.created, 'admin'),
      ).toBe(false);
      expect(
        isTransitionAllowed(terminal, order_status_type.cancelled, 'admin'),
      ).toBe(false);
    }
  });

  it('rejects a rider on a requiresAssignedRider row when they are not the assigned rider', () => {
    expect(
      isTransitionAllowed(
        order_status_type.rider_assigned,
        order_status_type.picked_up,
        'rider',
        {
          isAssignedRider: false,
        },
      ),
    ).toBe(false);
    expect(
      isTransitionAllowed(
        order_status_type.on_the_way,
        order_status_type.delivered,
        'rider',
        {
          isAssignedRider: false,
        },
      ),
    ).toBe(false);
  });

  it('allows a rider on a requiresAssignedRider row when they are the assigned rider', () => {
    expect(
      isTransitionAllowed(
        order_status_type.rider_assigned,
        order_status_type.picked_up,
        'rider',
        {
          isAssignedRider: true,
        },
      ),
    ).toBe(true);
  });

  it('gates the rider_assigned -> ready_for_pickup un-assign transition the same way', () => {
    expect(
      isTransitionAllowed(
        order_status_type.rider_assigned,
        order_status_type.ready_for_pickup,
        'rider',
        {
          isAssignedRider: true,
        },
      ),
    ).toBe(true);
    expect(
      isTransitionAllowed(
        order_status_type.rider_assigned,
        order_status_type.ready_for_pickup,
        'rider',
        {
          isAssignedRider: false,
        },
      ),
    ).toBe(false);
  });

  it('lets admin bypass requiresAssignedRider entirely', () => {
    expect(
      isTransitionAllowed(
        order_status_type.rider_assigned,
        order_status_type.picked_up,
        'admin',
      ),
    ).toBe(true);
  });

  it('treats a rider row without isAssignedRider opts as not-assigned', () => {
    expect(
      isTransitionAllowed(
        order_status_type.rider_assigned,
        order_status_type.picked_up,
        'rider',
      ),
    ).toBe(false);
  });

  it('rejects an unknown source string', () => {
    expect(
      isTransitionAllowed(
        order_status_type.pending_store_acceptance,
        order_status_type.accepted_by_store,
        'unknown-source',
      ),
    ).toBe(false);
  });

  it('every terminal status has no outgoing transitions at all', () => {
    for (const terminal of TERMINAL_STATUSES) {
      for (const to of Object.values(order_status_type)) {
        expect(isTransitionAllowed(terminal, to, 'admin')).toBe(false);
      }
    }
  });
});

describe('isRiderAssignedToOrder', () => {
  it('returns false when both the order and the actor have no rider id (null === null bug)', () => {
    expect(isRiderAssignedToOrder(null, null)).toBe(false);
  });

  it('returns false when the order has no rider assigned yet, regardless of the actor', () => {
    expect(isRiderAssignedToOrder(null, 'rider-1')).toBe(false);
  });

  it('returns false when the order has a rider assigned but the actor has no id', () => {
    expect(isRiderAssignedToOrder('rider-1', null)).toBe(false);
  });

  it('returns false when the ids do not match', () => {
    expect(isRiderAssignedToOrder('rider-1', 'rider-2')).toBe(false);
  });

  it('returns true only when both ids are non-null and equal', () => {
    expect(isRiderAssignedToOrder('rider-1', 'rider-1')).toBe(true);
  });
});

describe('OrderStatusService.transition — rider_assigned requires a riderUserId', () => {
  function buildPrismaStub() {
    return {
      orders: { findUnique: jest.fn() },
      rider_profiles: { findUnique: jest.fn() },
      stores: { findUnique: jest.fn() },
      $transaction: jest.fn(),
    };
  }

  it('rejects with BadRequestException before touching the database when riderUserId is missing', async () => {
    const prismaStub = buildPrismaStub();
    const service = new OrderStatusService(
      prismaStub as unknown as PrismaService,
    );

    await expect(
      service.transition('order-1', order_status_type.rider_assigned, {
        userId: 'admin-1',
        source: 'admin',
      }),
    ).rejects.toThrow(BadRequestException);

    expect(prismaStub.orders.findUnique).not.toHaveBeenCalled();
  });

  it('rejects the same way when opts is provided but riderUserId is empty', async () => {
    const prismaStub = buildPrismaStub();
    const service = new OrderStatusService(
      prismaStub as unknown as PrismaService,
    );

    await expect(
      service.transition(
        'order-1',
        order_status_type.rider_assigned,
        { userId: 'admin-1', source: 'admin' },
        { notes: 'no rider attached' },
      ),
    ).rejects.toThrow(BadRequestException);

    expect(prismaStub.orders.findUnique).not.toHaveBeenCalled();
  });
});

describe('OrderStatusService.transition — delivery consistency & rider status', () => {
  it('rejects assigning a paused rider', async () => {
    const prismaStub = {
      orders: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1',
          status: order_status_type.ready_for_pickup,
          rider_user_id: null,
          deliveries: { id: 'del-1', rider_profile_id: null },
        }),
      },
      rider_profiles: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'rp-1',
          user_id: 'rider-1',
          status: 'paused',
        }),
      },
      $transaction: jest.fn(),
    };

    const service = new OrderStatusService(
      prismaStub as unknown as PrismaService,
    );

    await expect(
      service.transition(
        'order-1',
        order_status_type.rider_assigned,
        { userId: 'admin-1', source: 'admin' },
        { riderUserId: 'rider-1' },
      ),
    ).rejects.toThrow(BadRequestException);

    expect(prismaStub.$transaction).not.toHaveBeenCalled();
  });

  it('marks delivery failed, clears rider_profile_id, and sets updated_at on cancellation', async () => {
    const tx = {
      orders: {
        update: jest.fn().mockResolvedValue({
          id: 'order-1',
          status: order_status_type.cancelled,
          rider_user_id: 'rider-1',
          deliveries: { id: 'del-1', rider_profile_id: 'rp-1' },
        }),
      },
      deliveries: {
        update: jest.fn().mockResolvedValue({
          id: 'del-1',
          status: 'failed',
          rider_profile_id: null,
        }),
      },
      rider_profiles: { update: jest.fn(), updateMany: jest.fn() },
      order_status_history: { create: jest.fn() },
    };

    const prismaStub = {
      orders: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1',
          status: order_status_type.rider_assigned,
          rider_user_id: 'rider-1',
          deliveries: { id: 'del-1', rider_profile_id: 'rp-1' },
        }),
      },
      $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    };

    const service = new OrderStatusService(
      prismaStub as unknown as PrismaService,
    );
    await service.transition(
      'order-1',
      order_status_type.cancelled,
      { userId: 'admin-1', source: 'admin' },
      { notes: 'Customer requested cancel' },
    );

    expect(tx.orders.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: order_status_type.cancelled,
          updated_at: expect.any(Date),
        }),
      }),
    );
    expect(tx.deliveries.update).toHaveBeenCalledWith({
      where: { order_id: 'order-1' },
      data: expect.objectContaining({
        status: 'failed',
        rider_profile_id: null,
        failed_at: expect.any(Date),
        updated_at: expect.any(Date),
      }),
    });
  });

  it('increments rider total_deliveries inside transaction when delivered', async () => {
    const tx = {
      orders: {
        update: jest.fn().mockResolvedValue({
          id: 'order-1',
          status: order_status_type.delivered,
          rider_user_id: 'rider-1',
          deliveries: { id: 'del-1', rider_profile_id: 'rp-1' },
        }),
      },
      deliveries: {
        update: jest.fn().mockResolvedValue({
          id: 'del-1',
          status: 'delivered',
          rider_profile_id: 'rp-1',
        }),
      },
      rider_profiles: { update: jest.fn(), updateMany: jest.fn() },
      order_status_history: { create: jest.fn() },
    };

    const prismaStub = {
      orders: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1',
          status: order_status_type.on_the_way,
          rider_user_id: 'rider-1',
          deliveries: { id: 'del-1', rider_profile_id: 'rp-1' },
        }),
      },
      $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    };

    const service = new OrderStatusService(
      prismaStub as unknown as PrismaService,
    );
    await service.transition('order-1', order_status_type.delivered, {
      userId: 'rider-1',
      source: 'rider',
    });

    expect(tx.rider_profiles.update).toHaveBeenCalledWith({
      where: { id: 'rp-1' },
      data: {
        total_deliveries: { increment: 1 },
        updated_at: expect.any(Date),
      },
    });
  });
});
