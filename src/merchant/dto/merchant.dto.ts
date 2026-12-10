import { item_type_enum } from '@prisma/client';
import { Transform } from 'class-transformer';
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

const emptyToNull = ({ value }: { value: unknown }) =>
  value === '' ? null : value;

const optionalNumberOrNull = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null) return value;
  if (value === '') return null;
  return Number(value);
};

export class CreateMerchantCatalogItemDto {
  @IsUUID()
  store_id: string;

  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  category_id?: string | null;

  @IsOptional()
  @IsEnum(item_type_enum)
  item_type?: item_type_enum;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  slug?: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsString()
  image_url?: string | null;

  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(0)
  base_price_amount: number;

  @IsOptional()
  @IsBoolean()
  is_on_offer?: boolean;

  @IsOptional()
  @Transform(optionalNumberOrNull)
  @IsNumber()
  @Min(0)
  offer_price_amount?: number | null;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdateMerchantCatalogItemDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  slug?: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  category_id?: string | null;

  @IsOptional()
  @IsEnum(item_type_enum)
  item_type?: item_type_enum;

  @IsOptional()
  @Transform(optionalNumberOrNull)
  @IsNumber()
  @Min(0)
  base_price_amount?: number;

  @IsOptional()
  @IsString()
  image_url?: string | null;

  @IsOptional()
  @IsBoolean()
  is_on_offer?: boolean;

  @IsOptional()
  @Transform(optionalNumberOrNull)
  @IsNumber()
  @Min(0)
  offer_price_amount?: number | null;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class CreateMerchantCatalogCategoryDto {
  @IsUUID()
  store_id: string;

  @IsString()
  @IsNotEmpty()
  name: string;
}

export class UpdateMerchantCatalogCategoryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}
