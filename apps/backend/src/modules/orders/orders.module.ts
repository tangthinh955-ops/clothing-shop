import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MailModule } from '../mail/mail.module.js';
import { AdminPaymentsController } from '../payments/admin-payments.controller.js';
import { PaymentExpiryService } from '../payments/payment-expiry.service.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AdminInstagramOrderService } from './admin-instagram-order.service.js';
import { AdminOrderNotesService } from './admin-order-notes.service.js';
import { AdminOrderTransitionsService } from './admin-order-transitions.service.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { CheckoutController } from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';
import { OrderAccessGuard } from './order-access.guard.js';
import { OrderAccessService } from './order-access.service.js';
import { OrderCancellationRequestsService } from './order-cancellation-requests.service.js';
import { OrderCancellationService } from './order-cancellation.service.js';
import { OrderLookupService } from './order-lookup.service.js';
import { OrderNotificationWorker } from './order-notification-worker.service.js';
import { OrderNotificationsService } from './order-notifications.service.js';
import { OrderTransitionRunner } from './order-transition-runner.service.js';
import { OrdersController } from './orders.controller.js';
import { OrderCreationService } from './order-creation.service.js';

@Module({
  imports: [SettingsModule, InventoryModule, MailModule, PaymentsModule],
  providers: [CheckoutService, OrderCreationService, OrderNotificationsService, OrderNotificationWorker, OrderTransitionRunner, OrderCancellationService, OrderCancellationRequestsService, OrderAccessService, OrderLookupService, OrderAccessGuard, AdminOrdersService, AdminInstagramOrderService, AdminOrderNotesService, AdminOrderTransitionsService, PaymentExpiryService],
  controllers: [CheckoutController, OrdersController, AdminOrdersController, AdminPaymentsController],
  exports: [CheckoutService, OrderCreationService, PaymentExpiryService],
})
export class OrdersModule {}
