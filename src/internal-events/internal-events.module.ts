import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { InternalEventsController } from './internal-events.controller';
import { InternalSecretGuard } from './internal-secret.guard';

@Module({
  imports: [EventsModule],
  controllers: [InternalEventsController],
  providers: [InternalSecretGuard],
})
export class InternalEventsModule {}
