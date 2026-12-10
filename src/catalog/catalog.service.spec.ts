import { BadRequestException } from '@nestjs/common';
import { CatalogService } from './catalog.service';
import { PrismaService } from '../prisma/prisma.service';

describe('CatalogService offer validation and batch branch sync', () => {
  function buildPrismaStub() {
    const tx = {
      catalog_items: {
        create: jest.fn(),
        update: jest.fn(),
      },
      store_branches: {
        findMany: jest.fn().mockResolvedValue([{ id: 'b1' }, { id: 'b2' }]),
      },
      branch_catalog_items: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'bci-1', branch_id: 'b1' }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      catalog_items: {
        findUnique: jest.fn(),
      },
      $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    };
    return { prisma, tx };
  }

  it('rejects offer_price_amount >= base_price_amount on create', async () => {
    const { prisma } = buildPrismaStub();
    const service = new CatalogService(prisma as unknown as PrismaService);

    await expect(
      service.create({
        store_id: 'store-1',
        item_type: 'food_item',
        name: 'Burger',
        slug: 'burger',
        base_price_amount: 20,
        is_on_offer: true,
        offer_price_amount: 20,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('clears offer_price_amount when is_on_offer is false and batch-syncs branches in a transaction', async () => {
    const { prisma, tx } = buildPrismaStub();
    tx.catalog_items.create.mockResolvedValue({
      id: 'item-1',
      store_id: 'store-1',
      base_price_amount: 25,
      is_active: true,
      is_on_offer: false,
      offer_price_amount: null,
    });
    const service = new CatalogService(prisma as unknown as PrismaService);

    await service.create({
      store_id: 'store-1',
      item_type: 'food_item',
      name: 'Pizza',
      slug: 'pizza',
      base_price_amount: 25,
      is_on_offer: false,
      offer_price_amount: 15,
    });

    expect(tx.catalog_items.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        is_on_offer: false,
        offer_price_amount: null,
      }),
    });
    expect(tx.branch_catalog_items.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['bci-1'] } },
      data: expect.objectContaining({ price_amount: 25, is_available: true }),
    });
    expect(tx.branch_catalog_items.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          branch_id: 'b2',
          catalog_item_id: 'item-1',
          variant_id: null,
        }),
      ],
    });
  });

  it('clears offer_price_amount when disabling offer on update', async () => {
    const { prisma, tx } = buildPrismaStub();
    prisma.catalog_items.findUnique.mockResolvedValue({
      id: 'item-1',
      base_price_amount: 30,
      is_on_offer: true,
      offer_price_amount: 20,
    });
    tx.catalog_items.update.mockResolvedValue({
      id: 'item-1',
      store_id: 'store-1',
      base_price_amount: 30,
      is_active: true,
      is_on_offer: false,
      offer_price_amount: null,
    });

    const service = new CatalogService(prisma as unknown as PrismaService);
    await service.update('item-1', { is_on_offer: false });

    expect(tx.catalog_items.update).toHaveBeenCalledWith({
      where: { id: 'item-1' },
      data: expect.objectContaining({
        is_on_offer: false,
        offer_price_amount: null,
      }),
    });
  });

  it('allows enabling offer without offer_price_amount on update (toggleOffer flow)', async () => {
    const { prisma, tx } = buildPrismaStub();
    prisma.catalog_items.findUnique.mockResolvedValue({
      id: 'item-1',
      base_price_amount: 30,
      is_on_offer: false,
      offer_price_amount: null,
    });
    tx.catalog_items.update.mockResolvedValue({
      id: 'item-1',
      store_id: 'store-1',
      base_price_amount: 30,
      is_active: true,
      is_on_offer: true,
      offer_price_amount: null,
    });

    const service = new CatalogService(prisma as unknown as PrismaService);
    await service.update('item-1', { is_on_offer: true });

    expect(tx.catalog_items.update).toHaveBeenCalledWith({
      where: { id: 'item-1' },
      data: expect.objectContaining({
        is_on_offer: true,
        offer_price_amount: null,
      }),
    });
  });

  it('allows creating an offer without offer_price_amount', async () => {
    const { prisma, tx } = buildPrismaStub();
    tx.catalog_items.create.mockResolvedValue({
      id: 'item-2',
      store_id: 'store-1',
      base_price_amount: 25,
      is_active: true,
      is_on_offer: true,
      offer_price_amount: null,
    });

    const service = new CatalogService(prisma as unknown as PrismaService);
    await service.create({
      store_id: 'store-1',
      item_type: 'food_item',
      name: 'Tacos',
      slug: 'tacos',
      base_price_amount: 25,
      is_on_offer: true,
    });

    expect(tx.catalog_items.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        is_on_offer: true,
        offer_price_amount: null,
      }),
    });
  });

  it('rejects offer_price_amount <= 0 or >= base_price_amount when provided on update', async () => {
    const { prisma } = buildPrismaStub();
    prisma.catalog_items.findUnique.mockResolvedValue({
      id: 'item-1',
      base_price_amount: 30,
      is_on_offer: false,
      offer_price_amount: null,
    });

    const service = new CatalogService(prisma as unknown as PrismaService);

    await expect(
      service.update('item-1', { is_on_offer: true, offer_price_amount: 0 }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.update('item-1', { is_on_offer: true, offer_price_amount: 30 }),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('accepts valid 0 < offer_price_amount < base_price_amount on update', async () => {
    const { prisma, tx } = buildPrismaStub();
    prisma.catalog_items.findUnique.mockResolvedValue({
      id: 'item-1',
      base_price_amount: 30,
      is_on_offer: false,
      offer_price_amount: null,
    });
    tx.catalog_items.update.mockResolvedValue({
      id: 'item-1',
      store_id: 'store-1',
      base_price_amount: 30,
      is_active: true,
      is_on_offer: true,
      offer_price_amount: 22.5,
    });

    const service = new CatalogService(prisma as unknown as PrismaService);
    await service.update('item-1', {
      is_on_offer: true,
      offer_price_amount: 22.5,
    });

    expect(tx.catalog_items.update).toHaveBeenCalledWith({
      where: { id: 'item-1' },
      data: expect.objectContaining({
        is_on_offer: true,
        offer_price_amount: 22.5,
      }),
    });
  });
});
