import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export class TotpCodeDto {
  @ApiProperty({ minLength: 6, maxLength: 20, description: 'Mã TOTP 6 chữ số hoặc mã dự phòng XXXX-XXXX' })
  @Transform(trim)
  @IsString()
  @Length(6, 20, { message: 'Vui lòng nhập mã xác thực hợp lệ.' })
  code!: string;
}

export class DisableTotpDto extends TotpCodeDto {
  @ApiProperty({ format: 'password', writeOnly: true, maxLength: 128 })
  @IsString()
  @Length(1, 128, { message: 'Vui lòng nhập mật khẩu hiện tại.' })
  password!: string;
}
