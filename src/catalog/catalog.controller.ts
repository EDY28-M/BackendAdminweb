import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Body,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CatalogService } from './catalog.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import {
  CreateCatalogCategoryDto,
  CreateCatalogItemDto,
  UpdateCatalogItemDto,
} from './dto/catalog.dto';
import { parseQueryLimit } from '../common/pagination';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  findAll(@Query('limit') limit?: string) {
    return this.catalogService.findAll(parseQueryLimit(limit));
  }

  @Get('options/categories/:storeId')
  getCategories(@Param('storeId', ParseUUIDPipe) storeId: string) {
    return this.catalogService.getCategories(storeId);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateData: UpdateCatalogItemDto,
  ) {
    return this.catalogService.update(id, updateData);
  }

  @Post()
  create(@Body() createData: CreateCatalogItemDto) {
    return this.catalogService.create(createData);
  }

  @Post('categories')
  createCategory(@Body() data: CreateCatalogCategoryDto) {
    return this.catalogService.createCategory(data);
  }
}
