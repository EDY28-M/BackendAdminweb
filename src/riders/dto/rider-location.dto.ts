import {
  IsIn,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  Max,
  Min,
} from 'class-validator';

export class RiderLocationDto {
  @IsLatitude()
  latitude: number;
  @IsLongitude()
  longitude: number;
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(359.99)
  heading?: number;
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(9999)
  accuracy_meters?: number;
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(200)
  speed_kph?: number;
}

export class RiderAvailabilityDto {
  @IsIn(['offline', 'available', 'busy'])
  state: 'offline' | 'available' | 'busy';
}
