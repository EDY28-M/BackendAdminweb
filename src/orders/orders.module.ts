import { Module } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { OrderStatusService } from './order-status.service';
import { OrdersController } from './orders.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  providers: [OrdersService, OrderStatusService],
  controllers: [OrdersController],
  exports: [OrderStatusService],
})
export class OrdersModule {}
