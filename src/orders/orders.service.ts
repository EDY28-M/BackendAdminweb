import {
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_QUERY_LIMIT } from '../common/pagination';

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async findAll(take = DEFAULT_QUERY_LIMIT) {
    return this.prisma.orders.findMany({
      include: {
        users_orders_customer_user_idTousers: {
          select: {
            first_name: true,
            last_name: true,
            email: true,
            phone_e164: true,
          },
        },
        users_orders_rider_user_idTousers: {
          select: { first_name: true, last_name: true },
        },
        store_branches: true,
        stores: { select: { name: true } },
        payments: {
          select: {
            id: true,
            status: true,
            amount: true,
            payment_methods: { select: { code: true } },
          },
        },
      },
      orderBy: { created_at: 'desc' },
      take,
    });
  }

  async findOne(id: string) {
    const order = await this.prisma.orders.findUnique({
      where: { id },
      include: {
        users_orders_customer_user_idTousers: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
            phone_e164: true,
            photo_url: true,
            status: true,
          },
        },
        users_orders_rider_user_idTousers: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
            phone_e164: true,
            photo_url: true,
            status: true,
          },
        },
        store_branches: true,
        order_items: true,
        stores: true,
        payments: {
          select: {
            id: true,
            status: true,
            amount: true,
            payment_methods: { select: { code: true } },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async confirmCash(
    actorId: string,
    orderId: string,
    paymentId: string,
    receivedAmount: number,
  ) {
    const url = this.config.get<string>('APP_BACKEND_INTERNAL_URL');
    const secret = this.config.get<string>('INTERNAL_EVENTS_SECRET');
    if (!url || !secret)
      throw new ServiceUnavailableException('Servicio de pagos no configurado');
    let response: Response;
    try {
      response = await fetch(
        `${url}/api/internal/payments/${orderId}/${paymentId}/confirm-cash`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-internal-secret': secret,
          },
          body: JSON.stringify({
            actor_id: actorId,
            received_amount: receivedAmount,
          }),
          signal: AbortSignal.timeout(5000),
        },
      );
    } catch {
      throw new ServiceUnavailableException(
        'Servicio de pagos no disponible; verifica el estado antes de reintentar',
      );
    }
    const rawText = await response.text();
    let body: { message?: string; data?: unknown } | null = null;
    if (rawText) {
      try {
        const parsed: unknown = JSON.parse(rawText);
        if (parsed && typeof parsed === 'object') {
          body = parsed as { message?: string; data?: unknown };
        }
      } catch {
        throw new ServiceUnavailableException(
          'Respuesta inválida del servicio de pagos; verifica el estado antes de reintentar',
        );
      }
    }
    if (!response.ok) {
      if (!body || response.status >= 500) {
        throw new ServiceUnavailableException(
          body?.message ??
            'Servicio de pagos no disponible; verifica el estado antes de reintentar',
        );
      }
      throw new HttpException(
        body.message ?? 'No se pudo confirmar el pago',
        response.status,
      );
    }
    if (!body) {
      throw new ServiceUnavailableException(
        'Respuesta vacía del servicio de pagos; verifica el estado antes de reintentar',
      );
    }
    return body.data;
  }
}
