import { Injectable, NotFoundException } from '@nestjs/common';
import { user_status_type } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_QUERY_LIMIT } from '../common/pagination';

const USER_SAFE_SELECT = {
  id: true,
  phone_e164: true,
  email: true,
  auth_provider: true,
  google_sub: true,
  first_name: true,
  last_name: true,
  photo_url: true,
  status: true,
  is_phone_verified: true,
  is_email_verified: true,
  last_login_at: true,
  created_at: true,
  updated_at: true,
  deleted_at: true,
} as const;

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findAll(take = DEFAULT_QUERY_LIMIT) {
    return this.prisma.users.findMany({
      select: {
        ...USER_SAFE_SELECT,
        user_roles: { include: { roles: true } },
        merchant_profiles: { select: { id: true, business_name: true } },
      },
      orderBy: { created_at: 'desc' },
      take,
    });
  }

  async findOne(id: string) {
    const user = await this.prisma.users.findUnique({
      where: { id },
      select: USER_SAFE_SELECT,
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateStatus(id: string, status: user_status_type) {
    return this.prisma.users.update({
      where: { id },
      data: { status },
      select: USER_SAFE_SELECT,
    });
  }
}
