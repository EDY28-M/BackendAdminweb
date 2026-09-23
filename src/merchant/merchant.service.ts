import {
  Injectable,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OrderStatusService } from '../orders/order-status.service';
import { order_status_type } from '@prisma/client';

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
  ) {
    const branches = await this.prisma.store_branches.findMany({
      where: { store_id: storeId, status: 'active' },
      select: { id: true },
    });
    if (branches.length === 0) return;

    for (const branch of branches) {
      const existing = await this.prisma.branch_catalog_items.findFirst({
        where: {
          branch_id: branch.id,
          catalog_item_id: catalogItemId,
          variant_id: null,
        },
      });
      if (existing) {
        await this.prisma.branch_catalog_items.update({
          where: { id: existing.id },
          data: {
            price_amount: priceAmount,
            is_available: isActive,
          },
        });
      } else {
        await this.prisma.branch_catalog_items.create({
          data: {
            branch_id: branch.id,
            catalog_item_id: catalogItemId,
            variant_id: null,
            price_amount: priceAmount,
            is_available: isActive,
            availability_mode: 'manual',
            stock_qty: null,
          },
        });
      }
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
    data: any,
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

  async createCatalogItem(merchantId: string, data: any) {
    await this.ensureStoreBelongsToMerchant(merchantId, data.store_id);
    const slug = (data.name || 'item')
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 200);
    const item = await this.prisma.catalog_items.create({
      data: {
        store_id: data.store_id,
        category_id: data.category_id || null,
        item_type: data.item_type || 'food_item',
        name: data.name,
        slug: slug,
        description: data.description || null,
        base_price_amount: Number(data.base_price_amount) || 0,
        image_url: data.image_url || null,
        is_active: true,
        is_on_offer: Boolean(data.is_on_offer),
        offer_price_amount:
          data.offer_price_amount != null
            ? Number(data.offer_price_amount)
            : null,
      },
    });
    await this.syncBranchCatalogItems(
      item.store_id,
      item.id,
      Number(item.base_price_amount),
      item.is_active,
    );
    return item;
  }

  async updateCatalogItem(merchantId: string, itemId: string, data: any) {
    const item = await this.prisma.catalog_items.findFirst({
      where: { id: itemId, stores: { merchant_id: merchantId } },
    });
    if (!item) throw new NotFoundException('Producto no encontrado');
    const updateData: any = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.slug !== undefined) updateData.slug = data.slug;
    if (data.description !== undefined)
      updateData.description = data.description;
    if (data.category_id !== undefined)
      updateData.category_id = data.category_id || null;
    if (data.item_type !== undefined) updateData.item_type = data.item_type;
    if (data.base_price_amount !== undefined)
      updateData.base_price_amount = Number(data.base_price_amount);
    if (data.image_url !== undefined)
      updateData.image_url = data.image_url || null;
    if (data.is_active !== undefined) updateData.is_active = data.is_active;
    if (data.is_on_offer !== undefined)
      updateData.is_on_offer = data.is_on_offer;
    if (data.offer_price_amount !== undefined)
      updateData.offer_price_amount =
        data.offer_price_amount != null
          ? Number(data.offer_price_amount)
          : null;
    const updated = await this.prisma.catalog_items.update({
      where: { id: itemId },
      data: updateData,
    });
    await this.syncBranchCatalogItems(
      updated.store_id,
      updated.id,
      Number(updated.base_price_amount),
      updated.is_active,
    );
    return updated;
  }

  async deleteCatalogItem(merchantId: string, itemId: string) {
    const item = await this.prisma.catalog_items.findFirst({
      where: { id: itemId, stores: { merchant_id: merchantId } },
    });
    if (!item) throw new NotFoundException('Producto no encontrado');
    await this.prisma.catalog_items.delete({ where: { id: itemId } });
    return { success: true };
  }

  async createCatalogCategory(merchantId: string, data: any) {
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

  async getOrdersByMerchant(merchantId: string) {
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
    });
  }
}
