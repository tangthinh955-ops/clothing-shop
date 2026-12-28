import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import type { UserIdentity } from '../auth/identity.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { CreateRefundDto, RecordPaymentDto, UpdateRefundStatusDto, VoidObligationDto } from './dto/payments.dto.js';
import { PaymentExpiryService } from './payment-expiry.service.js';
import { PaymentsService } from './payments.service.js';

@Controller('admin')
@UseGuards(SessionGuard, RolesGuard)
@Roles('ADMIN')
export class AdminPaymentsController {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(PaymentExpiryService) private readonly expiry: PaymentExpiryService,
  ) {}

  @Get('orders/:id/payments')
  getLedger(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.getAdminOrderLedger(id);
  }

  @Post('orders/:id/payments')
  recordPayment(
    @CurrentUser() user: UserIdentity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordPaymentDto,
  ) {
    return this.payments.recordPayment(user.id, id, dto);
  }

  @Post('refunds')
  createRefund(
    @CurrentUser() user: UserIdentity,
    @Body() dto: CreateRefundDto,
  ) {
    return this.payments.createRefund(user.id, dto);
  }

  @Patch('refunds/:id/status')
  updateRefundStatus(
    @CurrentUser() user: UserIdentity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRefundStatusDto,
  ) {
    return this.payments.updateRefundStatus(user.id, id, dto);
  }

  @Post('refund-obligations/:id/void')
  @HttpCode(200)
  voidObligation(
    @CurrentUser() user: UserIdentity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidObligationDto,
  ) {
    return this.payments.voidObligation(user.id, id, dto.reason);
  }

  @Post('orders/expire-overdue')
  @HttpCode(200)
  async expireOverdue() {
    const expiredCount = await this.expiry.expireOverdueBankOrders();
    return { expiredCount };
  }
}
