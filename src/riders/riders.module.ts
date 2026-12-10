import { Module } from '@nestjs/common';
import { RidersController } from './riders.controller';
import { RidersPortalController } from './riders-portal.controller';
import { RidersService } from './riders.service';
import { RidersPortalService } from './riders-portal.service';
import { PrismaModule } from '../prisma/prisma.module';
import { OrdersModule } from '../orders/orders.module';

@Module({
  imports: [PrismaModule, OrdersModule],
  controllers: [RidersController, RidersPortalController],
  providers: [RidersService, RidersPortalService],
  exports: [RidersService],
})
export class RidersModule {}
