import { IsUUID } from 'class-validator';

export class AssignRiderDto {
  @IsUUID()
  rider_user_id: string;
}
