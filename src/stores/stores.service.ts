import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { DEFAULT_QUERY_LIMIT } from '../common/pagination';
import {
  CreateBusinessCategoryDto,
  CreateMerchantDto,
  UpdateBusinessCategoryDto,
  UpdateMerchantDto,
} from './dto/store.dto';

@Injectable()
export class StoresService {
  constructor(private prisma: PrismaService) {}

  async findAll(take = DEFAULT_QUERY_LIMIT) {
    return this.prisma.stores.findMany({
      include: {
        merchant_profiles: { include: { users: { select: { first_name: true, last_name: true, email: true, phone_e164: true } } } },
        business_categories: true,
      },
      orderBy: { created_at: 'desc' },
      take,
    });
  }

  async getMerchants() {
    return this.prisma.merchant_profiles.findMany({
      include: {
        users: {
          select: { first_name: true, last_name: true, email: true }
        }
      },
      orderBy: { business_name: 'asc' }
    });
  }

  async getCategories() {
    return this.prisma.business_categories.findMany({
      where: { is_active: true },
      orderBy: { name: 'asc' }
    });
  }

  async findOne(id: string) {
    const store = await this.prisma.stores.findUnique({
      where: { id },
      include: {
        merchant_profiles: { include: { users: { select: { first_name: true, last_name: true, email: true, phone_e164: true } } } },
        business_categories: true,
      }
    });
    if (!store) throw new NotFoundException('Store not found');
    return store;
  }

  async update(id: string, updateData: Prisma.storesUncheckedUpdateInput) {
    return this.prisma.stores.update({
      where: { id },
      data: updateData
    });
  }

  async create(createData: Prisma.storesUncheckedCreateInput) {
    // Las tiendas nacen en borrador ('draft'): el admin las publica manualmente
    // (botón "Publicar") para que recién ahí aparezcan en la app.
    const storeData = { ...createData, status: (createData.status ?? 'draft') as any };

    return this.prisma.$transaction(async (tx) => {
      const store = await tx.stores.create({ data: storeData });

      // Crear una dirección genérica para el branch si no se provee
      const address = await tx.addresses.create({
        data: {
          label: 'Principal',
          country_code: 'PE',
          region: 'Huánuco',
          province: 'Leoncio Prado',
          district: 'Rupa-Rupa',
          city: 'Tingo María',
          address_line1: 'Dirección principal de la tienda',
          latitude: -9.2956,
          longitude: -75.9986,
        },
      });

      // Create an active primary branch and default 10 km delivery zone so checkout never fails with 503.
      const branch = await tx.store_branches.create({
        data: {
          store_id: store.id,
          address_id: address.id,
          name: `${store.name} - Principal`,
          status: 'active',
          accepts_orders: true,
          avg_prep_time_minutes: 20,
        },
      });

      await tx.delivery_zones.create({
        data: {
          branch_id: branch.id,
          name: 'Zona principal (10 km)',
          zone_type: 'radius',
          center_lat: address.latitude,
          center_lng: address.longitude,
          radius_meters: 10000,
          base_fee_amount: 4.0,
          per_km_fee_amount: 0,
          min_eta_minutes: 20,
          max_eta_minutes: 45,
          is_active: true,
          priority: 1,
        },
      });

      return store;
    });
  }

  async createCategory(data: CreateBusinessCategoryDto) {
    const code = data.name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .substring(0, 50);

    if (!code) {
      throw new BadRequestException(
        'El nombre de la categoría debe contener letras o números',
      );
    }

    try {
      return await this.prisma.business_categories.create({
        data: {
          name: data.name,
          code,
          bg_color: data.bg_color ?? null,
          is_active: true,
        },
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        throw new ConflictException(
          'Ya existe una categoría con ese nombre o código',
        );
      }
      throw error;
    }
  }

  async updateCategory(id: string, data: UpdateBusinessCategoryDto) {
    const category = await this.prisma.business_categories.findUnique({
      where: { id },
    });
    if (!category) throw new NotFoundException('Categoría no encontrada');

    return this.prisma.business_categories.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.bg_color !== undefined && { bg_color: data.bg_color }),
        ...(data.is_active !== undefined && { is_active: data.is_active }),
      },
    });
  }

  async deleteCategory(id: string) {
    const category = await this.prisma.business_categories.findUnique({
      where: { id },
    });
    if (!category) throw new NotFoundException('Categoría no encontrada');

    // Soft delete: stores already reference this category (business_categories.stores),
    // so a hard delete would either cascade-break them or fail on the FK.
    return this.prisma.business_categories.update({
      where: { id },
      data: { is_active: false },
    });
  }

  async createMerchant(data: CreateMerchantDto) {
    const { email, password, first_name, last_name, business_name, legal_name, tax_id, phone } = data;

    try {
      return await this.prisma.$transaction(async (tx) => {
        // 1. Create User
        const salt = await bcrypt.genSalt(10);
        const password_hash = await bcrypt.hash(password, salt);
        
        const user = await tx.users.create({
          data: {
            email,
            first_name,
            last_name: last_name || '',
            password_hash,
            auth_provider: 'email',
            status: 'active',
            phone_e164: phone || null
          }
        });

        // 2. Create Role
        let role = await tx.roles.findUnique({
          where: { code: 'merchant' }
        });
        if (!role) {
          role = await tx.roles.create({
            data: {
              code: 'merchant',
              name: 'Merchant Owner'
            }
          });
        }

        await tx.user_roles.create({
          data: {
            user_id: user.id,
            role_id: role.id,
            scope_type: 'merchant'
          }
        });

        // 3. Create Merchant Profile
        const merchant = await tx.merchant_profiles.create({
          data: {
            owner_user_id: user.id,
            business_name,
            legal_name,
            tax_id,
            phone_e164: phone || null,
            billing_email: email,
            status: 'active'
          }
        });

        return merchant;
      });
    } catch (error: any) {
      if (error.code === 'P2002') {
        const field = error.meta?.target?.[0] || 'campo';
        const fieldNames: Record<string, string> = {
          'email': 'correo electrónico',
          'phone_e164': 'número de teléfono',
        };
        const friendlyName = fieldNames[field] || field;
        throw new ConflictException(`El ${friendlyName} ya está registrado. Usa uno diferente.`);
      }
      throw error;
    }
  }

  async updateMerchant(id: string, data: UpdateMerchantDto) {
    const merchant = await this.prisma.merchant_profiles.findUnique({
      where: { id },
      include: { users: true },
    });
    if (!merchant) throw new NotFoundException('Dueño no encontrado');

    const { first_name, last_name, email, phone, business_name, legal_name, tax_id, password } = data;
    const userId = merchant.owner_user_id;

    const userUpdate: any = {};
    if (first_name !== undefined) userUpdate.first_name = first_name;
    if (last_name !== undefined) userUpdate.last_name = last_name;
    if (email !== undefined) userUpdate.email = email;
    if (phone !== undefined) userUpdate.phone_e164 = phone || null;
    if (password && password.trim()) {
      userUpdate.password_hash = await bcrypt.hash(password, 10);
    }

    const merchantUpdate: any = {};
    if (business_name !== undefined) merchantUpdate.business_name = business_name;
    if (legal_name !== undefined) merchantUpdate.legal_name = legal_name;
    if (tax_id !== undefined) merchantUpdate.tax_id = tax_id;
    if (phone !== undefined) merchantUpdate.phone_e164 = phone || null;
    if (email !== undefined) merchantUpdate.billing_email = email;

    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(userUpdate).length) {
        await tx.users.update({ where: { id: userId }, data: userUpdate });
      }
      if (Object.keys(merchantUpdate).length) {
        await tx.merchant_profiles.update({ where: { id }, data: merchantUpdate });
      }
    });

    return this.prisma.merchant_profiles.findUnique({
      where: { id },
      include: { users: { select: { first_name: true, last_name: true, email: true, phone_e164: true } } },
    });
  }

  async remove(id: string) {
    const store = await this.prisma.stores.findUnique({ where: { id } });
    if (!store) throw new NotFoundException('Tienda no encontrada');

    try {
      await this.prisma.stores.delete({ where: { id } });
      return { success: true };
    } catch (error: any) {
      // FK constraint (P2003/P2014): la tienda tiene pedidos u otros registros
      // que impiden borrarla sin perder historial. Se sugiere despublicarla.
      if (error.code === 'P2003' || error.code === 'P2014') {
        throw new ConflictException(
          'No se puede eliminar: esta tienda tiene pedidos u otros registros asociados. Despublícala en su lugar para ocultarla de la app sin perder el historial.',
        );
      }
      throw error;
    }
  }
}
