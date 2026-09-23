import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { order_status_type } from '@prisma/client';
import { RiderOrderActionDto } from './rider-order-action.dto';

describe('RiderOrderActionDto', () => {
  const ALLOWED_STATUSES: order_status_type[] = [
    order_status_type.picked_up,
    order_status_type.on_the_way,
    order_status_type.delivered,
    order_status_type.failed_delivery,
    order_status_type.returned_to_store,
  ];

  it.each(ALLOWED_STATUSES)('accepts %s', async (status) => {
    const dto = plainToInstance(RiderOrderActionDto, { status });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  const DISALLOWED_STATUSES = Object.values(order_status_type).filter(
    (status) => !ALLOWED_STATUSES.includes(status),
  );

  it.each(DISALLOWED_STATUSES)('rejects %s', async (status) => {
    const dto = plainToInstance(RiderOrderActionDto, { status });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects a completely invalid value', async () => {
    const dto = plainToInstance(RiderOrderActionDto, {
      status: 'not_a_status',
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });
});
