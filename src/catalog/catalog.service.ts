import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { DEFAULT_QUERY_LIMIT } from '../common/pagination';
import { CreateCatalogCategoryDto } from './dto/catalog.dto';

@Injectable()
export class CatalogService {
  constructor(private prisma: PrismaService) {}

  private async syncBranchCatalogItems(
    storeId: string,
    catalogItemId: string,
    priceAmount: number,
    isActive: boolean,
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const branches = await tx.store_branches.findMany({
      where: { store_id: storeId, status: 'active' },
      select: { id: true },
    });
    if (branches.length === 0) return;

    const branchIds = branches.map((b) => b.id);
    const existing = await tx.branch_catalog_items.findMany({
      where: {
        branch_id: { in: branchIds },
        catalog_item_id: catalogItemId,
        variant_id: null,
      },
      select: { id: true, branch_id: true },
    });

    const existingBranchIds = new Set(existing.map((item) => item.branch_id));
    const existingIds = existing.map((item) => item.id);

    if (existingIds.length > 0) {
      await tx.branch_catalog_items.updateMany({
        where: { id: { in: existingIds } },
        data: {
          price_amount: priceAmount,
          is_available: isActive,
          updated_at: new Date(),
        },
      });
    }

    const missingBranchIds = branchIds.filter(
      (branchId) => !existingBranchIds.has(branchId),
    );
    if (missingBranchIds.length > 0) {
      await tx.branch_catalog_items.createMany({
        data: missingBranchIds.map((branchId) => ({
          branch_id: branchId,
          catalog_item_id: catalogItemId,
          variant_id: null,
          price_amount: priceAmount,
          is_available: isActive,
          availability_mode: 'manual',
          stock_qty: null,
        })),
      });
    }
  }

  async findAll(take = DEFAULT_QUERY_LIMIT) {
    return this.prisma.catalog_items.findMany({
      include: {
        stores: true,
        catalog_categories: true,
      },
      orderBy: { created_at: 'desc' },
      take,
    });
  }

  async getCategories(storeId: string) {
    if (!storeId) return [];
    return this.prisma.catalog_categories.findMany({
      where: { store_id: storeId, is_active: true },
      orderBy: { name: 'asc' },
    });
  }

  async findOne(id: string) {
    const item = await this.prisma.catalog_items.findUnique({
      where: { id },
      include: {
        stores: true,
        catalog_categories: true,
      },
    });
    if (!item) throw new NotFoundException('Product not found');
    return item;
  }

  private resolveOfferState(params: {
    basePrice: number;
    isOnOffer: boolean;
    rawOfferPrice: unknown;
  }): number | null {
    if (!params.isOnOffer) {
      return null;
    }
    if (params.rawOfferPrice == null) {
      return null;
    }
    const offerPrice = Number(params.rawOfferPrice);
    if (
      !Number.isFinite(offerPrice) ||
      offerPrice <= 0 ||
      offerPrice >= params.basePrice
    ) {
      throw new BadRequestException(
        'Offer price must be greater than 0 and less than base price',
      );
    }
    return offerPrice;
  }

  async update(
    id: string,
    updateData: Prisma.catalog_itemsUncheckedUpdateInput,
  ) {
    const current = await this.prisma.catalog_items.findUnique({
      where: { id },
      select: {
        id: true,
        base_price_amount: true,
        is_on_offer: true,
        offer_price_amount: true,
      },
    });
    if (!current) throw new NotFoundException('Product not found');

    const nextBasePrice =
      updateData.base_price_amount !== undefined
        ? Number(updateData.base_price_amount)
        : Number(current.base_price_amount);
    if (!Number.isFinite(nextBasePrice) || nextBasePrice < 0) {
      throw new BadRequestException(
        'Base price must be a number greater than or equal to 0',
      );
    }

    const nextIsOnOffer =
      updateData.is_on_offer !== undefined
        ? Boolean(updateData.is_on_offer)
        : current.is_on_offer;

    const normalizedUpdate: Prisma.catalog_itemsUncheckedUpdateInput = {
      ...updateData,
      updated_at: new Date(),
    };

    if (
      nextIsOnOffer ||
      updateData.is_on_offer === false ||
      updateData.offer_price_amount !== undefined
    ) {
      normalizedUpdate.offer_price_amount = this.resolveOfferState({
        basePrice: nextBasePrice,
        isOnOffer: nextIsOnOffer,
        rawOfferPrice:
          updateData.offer_price_amount !== undefined
            ? updateData.offer_price_amount
            : current.offer_price_amount,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.catalog_items.update({
        where: { id },
        data: normalizedUpdate,
      });

      await this.syncBranchCatalogItems(
        updated.store_id,
        updated.id,
        Number(updated.base_price_amount),
        updated.is_active,
        tx,
      );

      return updated;
    });
  }

  async create(createData: Prisma.catalog_itemsUncheckedCreateInput) {
    const basePrice = Number(createData.base_price_amount);
    if (!Number.isFinite(basePrice) || basePrice < 0) {
      throw new BadRequestException(
        'Base price must be a number greater than or equal to 0',
      );
    }

    const isOnOffer = Boolean(createData.is_on_offer);
    const offerPrice = this.resolveOfferState({
      basePrice,
      isOnOffer,
      rawOfferPrice: createData.offer_price_amount,
    });

    const normalizedCreate: Prisma.catalog_itemsUncheckedCreateInput = {
      ...createData,
      base_price_amount: basePrice,
      is_on_offer: isOnOffer,
      offer_price_amount: offerPrice,
    };

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.catalog_items.create({
        data: normalizedCreate,
      });
      await this.syncBranchCatalogItems(
        item.store_id,
        item.id,
        Number(item.base_price_amount),
        item.is_active,
        tx,
      );
      return item;
    });
  }

  async createCategory(data: CreateCatalogCategoryDto) {
    const slug = data.name
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/^-+|-+$/g, '');

    return this.prisma.catalog_categories.create({
      data: {
        store_id: data.store_id,
        name: data.name,
        slug,
        is_active: true,
      },
    });
  }
}
