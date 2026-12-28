import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { AdminOrderTransitionDto } from './admin-order-transition.dto.js';

export class ReturnReceiptItemDto {
  @IsUUID()
  variantId!: string;

  @IsInt()
  @Min(0)
  @Max(99)
  receivedQuantity!: number;

  @IsInt()
  @Min(0)
  @Max(99)
  restockableQuantity!: number;
}

export class AdminOrderReturnReceiptDto extends AdminOrderTransitionDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(3, 500)
  reason!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ReturnReceiptItemDto)
  items!: ReturnReceiptItemDto[];
}
