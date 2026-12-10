import { OmitType, PartialType } from '@nestjs/mapped-types';
import { item_type_enum } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class CreateCatalogItemDto {
  @IsUUID()
  store_id: string;

  @IsOptional()
  @IsUUID()
  category_id?: string | null;

  @IsEnum(item_type_enum)
  item_type: item_type_enum;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  slug: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsString()
  image_url?: string | null;

  @IsOptional()
  @IsString()
  sku?: string | null;

  @IsOptional()
  @IsString()
  barcode?: string | null;

  @IsOptional()
  @IsString()
  brand?: string | null;

  @IsOptional()
  @IsString()
  unit_label?: string | null;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  base_price_amount: number;

  @IsOptional()
  @IsBoolean()
  is_on_offer?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  offer_price_amount?: number | null;

  @IsOptional()
  @IsBoolean()
  requires_age_verification?: boolean;

  @IsOptional()
  @IsBoolean()
  allows_notes?: boolean;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdateCatalogItemDto extends PartialType(
  OmitType(CreateCatalogItemDto, ['store_id'] as const),
) {}

export class CreateCatalogCategoryDto {
  @IsUUID()
  store_id: string;

  @IsString()
  @IsNotEmpty()
  name: string;
}
