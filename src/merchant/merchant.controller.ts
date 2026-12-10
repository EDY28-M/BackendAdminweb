import {
  Controller,
  Get,
  Patch,
  Param,
  ParseUUIDPipe,
  Body,
  Post,
  Delete,
  Query,
  UseGuards,
  Request,
  ForbiddenException,
} from '@nestjs/common';
import { MerchantService } from './merchant.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UpdateOrderStatusDto } from '../orders/dto/update-order-status.dto';
import {
  CreateMerchantCatalogCategoryDto,
  CreateMerchantCatalogItemDto,
  UpdateMerchantCatalogCategoryDto,
  UpdateMerchantCatalogItemDto,
} from './dto/merchant.dto';
import { parseQueryLimit } from '../common/pagination';

interface RequestWithMerchantUser {
  user: { id: string; merchant_id?: string };
}

@UseGuards(JwtAuthGuard)
@Controller('merchant')
export class MerchantController {
  constructor(private readonly merchantService: MerchantService) {}

  @Get('orders')
  getOrders(
    @Request() req: RequestWithMerchantUser,
    @Query('limit') limit?: string,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId) return [];
    return this.merchantService.getOrdersByMerchant(
      merchantId,
      parseQueryLimit(limit),
    );
  }

  @Get('stores')
  getStores(@Request() req: RequestWithMerchantUser) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId) return [];
    return this.merchantService.getStoresByMerchant(merchantId);
  }

  @Get('catalog/options/categories/:storeId')
  getCatalogCategories(
    @Request() req: RequestWithMerchantUser,
    @Param('storeId', ParseUUIDPipe) storeId: string,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId) return [];
    return this.merchantService.getCatalogCategories(merchantId, storeId);
  }

  @Get('catalog/categories/list/:storeId')
  getCatalogCategoriesAll(
    @Request() req: RequestWithMerchantUser,
    @Param('storeId', ParseUUIDPipe) storeId: string,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId) return [];
    return this.merchantService.getCatalogCategoriesAll(merchantId, storeId);
  }

  @Get('catalog/:storeId')
  getCatalog(
    @Request() req: RequestWithMerchantUser,
    @Param('storeId', ParseUUIDPipe) storeId: string,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId) return [];
    return this.merchantService.getCatalogByStore(merchantId, storeId);
  }

  @Post('catalog/categories')
  createCatalogCategory(
    @Request() req: RequestWithMerchantUser,
    @Body() data: CreateMerchantCatalogCategoryDto,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId)
      throw new ForbiddenException('No merchant associated with this account');
    return this.merchantService.createCatalogCategory(merchantId, data);
  }

  @Patch('catalog/categories/:id')
  updateCatalogCategory(
    @Request() req: RequestWithMerchantUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateMerchantCatalogCategoryDto,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId)
      throw new ForbiddenException('No merchant associated with this account');
    return this.merchantService.updateCatalogCategory(merchantId, id, data);
  }

  @Delete('catalog/categories/:id')
  deleteCatalogCategory(
    @Request() req: RequestWithMerchantUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId)
      throw new ForbiddenException('No merchant associated with this account');
    return this.merchantService.deleteCatalogCategory(merchantId, id);
  }

  @Post('catalog')
  createCatalogItem(
    @Request() req: RequestWithMerchantUser,
    @Body() data: CreateMerchantCatalogItemDto,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId)
      throw new ForbiddenException('No merchant associated with this account');
    return this.merchantService.createCatalogItem(merchantId, data);
  }

  @Patch('catalog/:id')
  updateCatalogItem(
    @Request() req: RequestWithMerchantUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateMerchantCatalogItemDto,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId)
      throw new ForbiddenException('No merchant associated with this account');
    return this.merchantService.updateCatalogItem(merchantId, id, data);
  }

  @Delete('catalog/:id')
  deleteCatalogItem(
    @Request() req: RequestWithMerchantUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId)
      throw new ForbiddenException('No merchant associated with this account');
    return this.merchantService.deleteCatalogItem(merchantId, id);
  }

  @Patch('orders/:id/status')
  updateOrderStatus(
    @Request() req: RequestWithMerchantUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    const merchantId = req.user?.merchant_id;
    if (!merchantId)
      throw new ForbiddenException('No merchant associated with this account');
    return this.merchantService.updateOrderStatus(
      merchantId,
      id,
      dto.status,
      req.user.id,
      dto.notes,
    );
  }
}
