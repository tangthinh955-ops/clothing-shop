import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { AdminDashboardService } from './admin-dashboard.service.js';
import { DashboardQueryDto } from './dto/dashboard-query.dto.js';

@ApiTags('admin')
@Controller('admin/dashboard')
@UseGuards(SessionGuard, RolesGuard)
@Roles('ADMIN')
export class AdminDashboardController {
  constructor(@Inject(AdminDashboardService) private readonly dashboard: AdminDashboardService) {}

  @Get()
  overview(@Query() query: DashboardQueryDto) {
    return this.dashboard.overview(query.range);
  }
}
