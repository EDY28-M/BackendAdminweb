import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { rider_status_type } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcrypt';
import { DEFAULT_QUERY_LIMIT } from '../common/pagination';
import { CreateRiderDto } from './dto/rider.dto';

@Injectable()
export class RidersService {
  constructor(private prisma: PrismaService) {}

  async findAll(take = DEFAULT_QUERY_LIMIT) {
    return this.prisma.rider_profiles.findMany({
      include: {
        users: {
          select: { id: true, first_name: true, last_name: true, email: true, phone_e164: true },
        },
      },
      orderBy: { created_at: 'desc' },
      take,
    });
  }

  async findOne(id: string) {
    const rider = await this.prisma.rider_profiles.findUnique({
      where: { id },
      include: {
        users: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
            phone_e164: true,
            photo_url: true,
            status: true,
            created_at: true,
          },
        },
      },
    });
    if (!rider) throw new NotFoundException('Repartidor no encontrado');
    return rider;
  }

  async create(data: CreateRiderDto) {
    const { email, password, first_name, last_name, phone, document_type, document_number, vehicle_type, vehicle_plate } = data;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const password_hash = await bcrypt.hash(password, 10);

        const user = await tx.users.create({
          data: {
            email,
            first_name,
            last_name: last_name || '',
            password_hash,
            auth_provider: 'email',
            status: 'active',
            phone_e164: phone || null,
          },
        });

        let role = await tx.roles.findUnique({ where: { code: 'rider' } });
        if (!role) {
          role = await tx.roles.create({
            data: { code: 'rider', name: 'Repartidor' },
          });
        }

        await tx.user_roles.create({
          data: {
            user_id: user.id,
            role_id: role.id,
            scope_type: 'platform',
          },
        });

        const riderProfile = await tx.rider_profiles.create({
          data: {
            user_id: user.id,
            document_type,
            document_number,
            vehicle_type,
            vehicle_plate: vehicle_plate || null,
            status: 'active',
          },
          include: {
            users: { select: { first_name: true, last_name: true, email: true, phone_e164: true } },
          },
        });

        return riderProfile;
      });
    } catch (error: any) {
      if (error.code === 'P2002') {
        const field = error.meta?.target?.[0] || 'campo';
        const names: Record<string, string> = { email: 'correo', phone_e164: 'teléfono' };
        throw new ConflictException(`El ${names[field] || field} ya está registrado.`);
      }
      throw error;
    }
  }

  async updateStatus(id: string, status: rider_status_type) {
    return this.prisma.rider_profiles.update({
      where: { id },
      data: { status, updated_at: new Date() },
    });
  }
}
