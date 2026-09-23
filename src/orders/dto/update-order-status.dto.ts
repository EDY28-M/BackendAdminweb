import { IsEnum, IsOptional, IsString } from 'class-validator';
import { order_status_type } from '@prisma/client';

export class UpdateOrderStatusDto {
  @IsEnum(order_status_type)
  status: order_status_type;

  @IsOptional()
  @IsString()
  notes?: string;
}
