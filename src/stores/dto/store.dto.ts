import { PartialType } from '@nestjs/mapped-types';
import {
  catalog_mode_type,
  service_mode_type,
  store_status_type,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class CreateStoreDto {
  @IsUUID()
  merchant_id: string;

  @IsUUID()
  business_category_id: string;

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
  logo_url?: string | null;

  @IsOptional()
  @IsString()
  cover_image_url?: string | null;

  @IsEnum(service_mode_type)
  service_mode: service_mode_type;

  @IsEnum(catalog_mode_type)
  catalog_mode: catalog_mode_type;

  @IsOptional()
  @IsEnum(store_status_type)
  status?: store_status_type;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  min_order_amount?: number | null;
}

export class UpdateStoreDto extends PartialType(CreateStoreDto) {}

export class CreateBusinessCategoryDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  bg_color?: string | null;
}

export class UpdateBusinessCategoryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  bg_color?: string | null;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class CreateMerchantDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsString()
  @IsNotEmpty()
  first_name: string;

  @IsOptional()
  @IsString()
  last_name?: string;

  @IsString()
  @IsNotEmpty()
  business_name: string;

  @IsOptional()
  @IsString()
  legal_name?: string | null;

  @IsOptional()
  @IsString()
  tax_id?: string | null;

  @IsOptional()
  @IsString()
  phone?: string | null;
}

export class UpdateMerchantDto {
  @IsOptional()
  @IsString()
  first_name?: string;

  @IsOptional()
  @IsString()
  last_name?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string | null;

  @IsOptional()
  @IsString()
  business_name?: string;

  @IsOptional()
  @IsString()
  legal_name?: string | null;

  @IsOptional()
  @IsString()
  tax_id?: string | null;

  @IsOptional()
  @IsString()
  @ValidateIf(
    (_obj, value) => typeof value === 'string' && value.trim().length > 0,
  )
  @MinLength(6)
  password?: string;
}
