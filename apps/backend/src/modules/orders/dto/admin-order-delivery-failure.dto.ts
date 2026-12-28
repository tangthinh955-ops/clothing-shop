import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { AdminOrderTransitionDto } from './admin-order-transition.dto.js';

export class AdminOrderDeliveryFailureDto extends AdminOrderTransitionDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(3, 500)
  reason!: string;
}
