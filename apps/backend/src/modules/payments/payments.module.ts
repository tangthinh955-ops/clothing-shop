import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [SettingsModule],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
