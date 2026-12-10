import { rider_status_type, vehicle_type_enum } from '@prisma/client';
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';

export class CreateRiderDto {
  @IsString()
  @IsNotEmpty()
  first_name: string;

  @IsOptional()
  @IsString()
  last_name?: string;

  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsString()
  @IsNotEmpty()
  document_type: string;

  @IsString()
  @IsNotEmpty()
  document_number: string;

  @IsEnum(vehicle_type_enum)
  vehicle_type: vehicle_type_enum;

  @IsOptional()
  @IsString()
  vehicle_plate?: string;
}

export class UpdateRiderStatusDto {
  @IsEnum(rider_status_type)
  status: rider_status_type;
}
