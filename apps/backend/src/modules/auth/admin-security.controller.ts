import { Body, Controller, Get, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AdminSecurityService } from './admin-security.service.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { Roles } from './decorators/roles.decorator.js';
import { DisableTotpDto, TotpCodeDto } from './dto/totp.dto.js';
import type { UserIdentity } from './identity.js';
import { RolesGuard } from './roles.guard.js';
import { SessionGuard } from './session.guard.js';

@ApiTags('admin-security')
@Controller('admin/security/totp')
@UseGuards(SessionGuard, RolesGuard)
@Roles('ADMIN')
export class AdminSecurityController {
  constructor(@Inject(AdminSecurityService) private readonly security: AdminSecurityService) {}

  @Get()
  status(@CurrentUser() user: UserIdentity) {
    return this.security.getStatus(user.id);
  }

  @Post('setup')
  @HttpCode(200)
  setup(@CurrentUser() user: UserIdentity) {
    return this.security.setupTotp(user.id);
  }

  @Post('enable')
  @HttpCode(200)
  enable(@CurrentUser() user: UserIdentity, @Body() dto: TotpCodeDto) {
    return this.security.enableTotp(user.id, dto.code);
  }

  @Post('disable')
  @HttpCode(200)
  disable(@CurrentUser() user: UserIdentity, @Body() dto: DisableTotpDto) {
    return this.security.disableTotp(user.id, dto.password, dto.code);
  }
}
