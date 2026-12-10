import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Delete,
  Body,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { StoresService } from './stores.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import {
  CreateBusinessCategoryDto,
  CreateMerchantDto,
  CreateStoreDto,
  UpdateBusinessCategoryDto,
  UpdateMerchantDto,
  UpdateStoreDto,
} from './dto/store.dto';
import { parseQueryLimit } from '../common/pagination';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@Controller('stores')
export class StoresController {
  constructor(private readonly storesService: StoresService) {}

  @Get()
  findAll(@Query('limit') limit?: string) {
    return this.storesService.findAll(parseQueryLimit(limit));
  }

  @Get('options/merchants')
  getMerchants() {
    return this.storesService.getMerchants();
  }

  @Get('options/categories')
  getCategories() {
    return this.storesService.getCategories();
  }

  @Patch('merchants/:id')
  updateMerchant(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateMerchantDto,
  ) {
    return this.storesService.updateMerchant(id, data);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.storesService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateData: UpdateStoreDto,
  ) {
    return this.storesService.update(id, updateData);
  }

  @Post()
  create(@Body() createData: CreateStoreDto) {
    return this.storesService.create(createData);
  }

  @Post('categories')
  createCategory(@Body() data: CreateBusinessCategoryDto) {
    return this.storesService.createCategory(data);
  }

  @Patch('categories/:id')
  updateCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateBusinessCategoryDto,
  ) {
    return this.storesService.updateCategory(id, data);
  }

  @Delete('categories/:id')
  deleteCategory(@Param('id', ParseUUIDPipe) id: string) {
    return this.storesService.deleteCategory(id);
  }

  @Post('merchants')
  createMerchant(@Body() data: CreateMerchantDto) {
    return this.storesService.createMerchant(data);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.storesService.remove(id);
  }
}
