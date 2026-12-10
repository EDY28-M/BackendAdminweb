import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OrderStatusService } from '../orders/order-status.service';
import { Prisma, order_status_type } from '@prisma/client';
import { DEFAULT_QUERY_LIMIT } from '../common/pagination';
import {
  CreateMerchantCatalogCategoryDto,
  CreateMerchantCatalogItemDto,
  UpdateMerchantCatalogCategoryDto,
  UpdateMerchantCatalogItemDto,
} from './dto/merchant.dto';

@Injectable()
export class MerchantService {
  constructor(
    private prisma: PrismaService,
    private orderStatusService: OrderStatusService,
  ) {}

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

  async updateOrderStatus(
    merchantId: string,
    orderId: string,
    newStatus: order_status_type,
    actorUserId: string,
    notes?: string,
  ) {
    const order = await this.prisma.orders.findFirst({
      where: { id: orderId, stores: { merchant_id: merchantId } },
    });
    if (!order) throw new NotFoundException('Pedido no encontrado');

    return this.orderStatusService.transition(
      orderId,
      newStatus,
      { userId: actorUserId, source: 'store' },
      { notes },
    );
  }

  async getStoresByMerchant(merchantId: string) {
    return this.prisma.stores.findMany({
      where: { merchant_id: merchantId },
      include: { business_categories: true },
      orderBy: { created_at: 'desc' },
    });
  }

  async ensureStoreBelongsToMerchant(merchantId: string, storeId: string) {
    const store = await this.prisma.stores.findFirst({
      where: { id: storeId, merchant_id: merchantId },
    });
    if (!store) throw new ForbiddenException('No tienes acceso a esta tienda');
    return store;
  }

  async getCatalogByStore(merchantId: string, storeId: string) {
    await this.ensureStoreBelongsToMerchant(merchantId, storeId);
    return this.prisma.catalog_items.findMany({
      where: { store_id: storeId },
      include: { catalog_categories: true },
      orderBy: { created_at: 'desc' },
    });
  }

  async getCatalogCategories(merchantId: string, storeId: string) {
    await this.ensureStoreBelongsToMerchant(merchantId, storeId);
    return this.prisma.catalog_categories.findMany({
      where: { store_id: storeId, is_active: true },
      orderBy: { name: 'asc' },
    });
  }

  async getCatalogCategoriesAll(merchantId: string, storeId: string) {
    await this.ensureStoreBelongsToMerchant(merchantId, storeId);
    return this.prisma.catalog_categories.findMany({
      where: { store_id: storeId },
      orderBy: { name: 'asc' },
    });
  }

  async updateCatalogCategory(
    merchantId: string,
    categoryId: string,
    data: UpdateMerchantCatalogCategoryDto,
  ) {
    const cat = await this.prisma.catalog_categories.findFirst({
      where: { id: categoryId, stores: { merchant_id: merchantId } },
    });
    if (!cat) throw new NotFoundException('Categoría no encontrada');
    const slug = data.name
      ? (data.name as string)
          .toLowerCase()
          .replace(/[^\w\s-]/g, '')
          .replace(/[\s_]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .substring(0, 140)
      : undefined;
    return this.prisma.catalog_categories.update({
      where: { id: categoryId },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(slug !== undefined && { slug }),
        ...(data.is_active !== undefined && { is_active: data.is_active }),
      },
    });
  }

  async deleteCatalogCategory(merchantId: string, categoryId: string) {
    const cat = await this.prisma.catalog_categories.findFirst({
      where: { id: categoryId, stores: { merchant_id: merchantId } },
    });
    if (!cat) throw new NotFoundException('Categoría no encontrada');
    await this.prisma.catalog_categories.delete({ where: { id: categoryId } });
    return { success: true };
  }

  private handleCatalogPrismaError(error: any): never {
    if (error?.code === 'P2002') {
      throw new ConflictException(
        'Ya existe un producto con el mismo identificador en esta tienda',
      );
    }
    if (error?.code === 'P2003') {
      throw new ConflictException(
        'Operación rechazada por restricciones de registros asociados',
      );
    }
    throw error;
  }

  async createCatalogItem(
    merchantId: string,
    data: CreateMerchantCatalogItemDto,
  ) {
    await this.ensureStoreBelongsToMerchant(merchantId, data.store_id);

    if (data.category_id) {
      const category = await this.prisma.catalog_categories.findFirst({
        where: { id: data.category_id, store_id: data.store_id },
        select: { id: true },
      });
      if (!category) {
        throw new BadRequestException('La categoría no pertenece a esta tienda');
      }
    }

    const basePrice = Number(data.base_price_amount);
    if (!Number.isFinite(basePrice) || basePrice < 0) {
      throw new BadRequestException(
        'El precio base debe ser un número mayor o igual a 0',
      );
    }

    const isOnOffer = Boolean(data.is_on_offer);
    let offerPrice: number | null = null;
    if (isOnOffer) {
      offerPrice =
        data.offer_price_amount != null ? Number(data.offer_price_amount) : NaN;
      if (
        !Number.isFinite(offerPrice) ||
        offerPrice <= 0 ||
        offerPrice >= basePrice
      ) {
        throw new BadRequestException(
          'El precio de oferta debe ser mayor a 0 y menor al precio base',
        );
      }
    }

    const slug = (data.name || 'item')
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 200);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const item = await tx.catalog_items.create({
          data: {
            store_id: data.store_id,
            category_id: data.category_id || null,
            item_type: data.item_type || 'food_item',
            name: data.name,
            slug,
            description: data.description || null,
            base_price_amount: basePrice,
            image_url: data.image_url || null,
            is_active: true,
            is_on_offer: isOnOffer,
            offer_price_amount: offerPrice,
          },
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
    } catch (error) {
      this.handleCatalogPrismaError(error);
    }
  }

  async updateCatalogItem(
    merchantId: string,
    itemId: string,
    data: UpdateMerchantCatalogItemDto,
  ) {
    const item = await this.prisma.catalog_items.findFirst({
      where: { id: itemId, stores: { merchant_id: merchantId } },
    });
    if (!item) throw new NotFoundException('Producto no encontrado');

    if (data.category_id) {
      const category = await this.prisma.catalog_categories.findFirst({
        where: { id: data.category_id, store_id: item.store_id },
        select: { id: true },
      });
      if (!category) {
        throw new BadRequestException('La categoría no pertenece a esta tienda');
      }
    }

    const nextBasePrice =
      data.base_price_amount !== undefined
        ? Number(data.base_price_amount)
        : Number(item.base_price_amount);
    if (!Number.isFinite(nextBasePrice) || nextBasePrice < 0) {
      throw new BadRequestException(
        'El precio base debe ser un número mayor o igual a 0',
      );
    }

    const nextIsOnOffer =
      data.is_on_offer !== undefined
        ? Boolean(data.is_on_offer)
        : item.is_on_offer;

    const updateData: any = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.slug !== undefined) updateData.slug = data.slug;
    if (data.description !== undefined)
      updateData.description = data.description;
    if (data.category_id !== undefined)
      updateData.category_id = data.category_id || null;
    if (data.item_type !== undefined) updateData.item_type = data.item_type;
    if (data.base_price_amount !== undefined)
      updateData.base_price_amount = nextBasePrice;
    if (data.image_url !== undefined)
      updateData.image_url = data.image_url || null;
    if (data.is_active !== undefined) updateData.is_active = data.is_active;
    if (data.is_on_offer !== undefined) updateData.is_on_offer = nextIsOnOffer;

    if (nextIsOnOffer) {
      const nextOfferPrice =
        data.offer_price_amount !== undefined
          ? data.offer_price_amount != null
            ? Number(data.offer_price_amount)
            : NaN
          : item.offer_price_amount != null
            ? Number(item.offer_price_amount)
            : NaN;
      if (
        !Number.isFinite(nextOfferPrice) ||
        nextOfferPrice <= 0 ||
        nextOfferPrice >= nextBasePrice
      ) {
        throw new BadRequestException(
          'El precio de oferta debe ser mayor a 0 y menor al precio base',
        );
      }
      updateData.offer_price_amount = nextOfferPrice;
    } else if (
      data.is_on_offer === false ||
      data.offer_price_amount !== undefined
    ) {
      updateData.offer_price_amount = null;
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.catalog_items.update({
          where: { id: itemId },
          data: updateData,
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
    } catch (error) {
      this.handleCatalogPrismaError(error);
    }
  }

  async deleteCatalogItem(merchantId: string, itemId: string) {
    const item = await this.prisma.catalog_items.findFirst({
      where: { id: itemId, stores: { merchant_id: merchantId } },
    });
    if (!item) throw new NotFoundException('Producto no encontrado');
    try {
      await this.prisma.catalog_items.delete({ where: { id: itemId } });
      return { success: true };
    } catch (error) {
      this.handleCatalogPrismaError(error);
    }
  }

  async createCatalogCategory(
    merchantId: string,
    data: CreateMerchantCatalogCategoryDto,
  ) {
    await this.ensureStoreBelongsToMerchant(merchantId, data.store_id);
    const slug = (data.name || 'cat')
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 140);
    return this.prisma.catalog_categories.create({
      data: {
        store_id: data.store_id,
        name: data.name,
        slug,
        is_active: true,
      },
    });
  }

  async getOrdersByMerchant(merchantId: string, take = DEFAULT_QUERY_LIMIT) {
    const stores = await this.prisma.stores.findMany({
      where: { merchant_id: merchantId },
      select: { id: true },
    });
    const storeIds = stores.map((s) => s.id);

    return this.prisma.orders.findMany({
      where: { store_id: { in: storeIds } },
      include: {
        users_orders_customer_user_idTousers: {
          select: {
            first_name: true,
            last_name: true,
            email: true,
            phone_e164: true,
          },
        },
        order_items: { include: { catalog_items: true } },
        store_branches: true,
        stores: { select: { name: true } },
        users_orders_rider_user_idTousers: {
          select: { first_name: true, last_name: true },
        },
      },
      orderBy: { created_at: 'desc' },
      take,
    });
  }
}
