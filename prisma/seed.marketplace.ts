import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

const DEFAULT_PASSWORD = 'Fastgo2026!';

function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function ensureRole(code: string, name: string, description: string) {
  return prisma.roles.upsert({
    where: { code },
    update: { name, description },
    create: { code, name, description },
  });
}

async function ensureBusinessCategory(data: {
  code: string;
  name: string;
  logo_url?: string;
  bg_color?: string;
}) {
  return prisma.business_categories.upsert({
    where: { code: data.code },
    update: {
      name: data.name,
      is_active: true,
      logo_url: data.logo_url,
      bg_color: data.bg_color,
    },
    create: {
      code: data.code,
      name: data.name,
      is_active: true,
      logo_url: data.logo_url,
      bg_color: data.bg_color,
    },
  });
}

async function ensureUserWithRole(data: {
  email: string;
  firstName: string;
  lastName?: string;
  phone?: string;
  roleCode: string;
  photoUrl?: string;
}) {
  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 10);

  let user = await prisma.users.findUnique({ where: { email: data.email } });

  if (!user) {
    user = await prisma.users.create({
      data: {
        email: data.email,
        phone_e164: data.phone,
        password_hash: passwordHash,
        auth_provider: 'email',
        first_name: data.firstName,
        last_name: data.lastName,
        photo_url: data.photoUrl,
        status: 'active',
        is_email_verified: true,
        is_phone_verified: Boolean(data.phone),
      },
    });
  } else {
    user = await prisma.users.update({
      where: { id: user.id },
      data: {
        first_name: data.firstName,
        last_name: data.lastName,
        photo_url: data.photoUrl,
        status: 'active',
        password_hash: user.password_hash ?? passwordHash,
      },
    });
  }

  const role = await prisma.roles.findUnique({ where: { code: data.roleCode } });
  if (!role) {
    throw new Error(`Rol no encontrado: ${data.roleCode}`);
  }

  const existingRole = await prisma.user_roles.findFirst({
    where: {
      user_id: user.id,
      role_id: role.id,
      scope_type: 'platform',
      scope_id: null,
    },
  });

  if (!existingRole) {
    await prisma.user_roles.create({
      data: {
        user_id: user.id,
        role_id: role.id,
        scope_type: 'platform',
        scope_id: null,
      },
    });
  }

  return user;
}

async function ensureMerchantProfile(ownerUserId: string, businessName: string, legalName?: string) {
  let merchant = await prisma.merchant_profiles.findFirst({
    where: { owner_user_id: ownerUserId },
  });

  if (!merchant) {
    merchant = await prisma.merchant_profiles.create({
      data: {
        owner_user_id: ownerUserId,
        business_name: businessName,
        legal_name: legalName,
        status: 'active',
      },
    });
  } else {
    merchant = await prisma.merchant_profiles.update({
      where: { id: merchant.id },
      data: {
        business_name: businessName,
        legal_name: legalName,
        status: 'active',
      },
    });
  }

  const existingMerchantUser = await prisma.merchant_users.findFirst({
    where: { merchant_id: merchant.id, user_id: ownerUserId },
  });

  if (!existingMerchantUser) {
    await prisma.merchant_users.create({
      data: {
        merchant_id: merchant.id,
        user_id: ownerUserId,
        role_code: 'owner',
      },
    });
  }

  return merchant;
}

async function ensureAddress(data: {
  label: string;
  contactName?: string;
  contactPhone?: string;
  region: string;
  province: string;
  district: string;
  city: string;
  address1: string;
  reference?: string;
  latitude: number;
  longitude: number;
}) {
  const existing = await prisma.addresses.findFirst({
    where: {
      city: data.city,
      district: data.district,
      address_line1: data.address1,
      latitude: data.latitude,
      longitude: data.longitude,
    },
  });

  if (existing) return existing;

  return prisma.addresses.create({
    data: {
      label: data.label,
      contact_name: data.contactName,
      contact_phone: data.contactPhone,
      country_code: 'PE',
      region: data.region,
      province: data.province,
      district: data.district,
      city: data.city,
      address_line1: data.address1,
      reference: data.reference,
      latitude: data.latitude,
      longitude: data.longitude,
    },
  });
}

async function ensureStore(data: {
  merchantId: string;
  businessCategoryId: string;
  name: string;
  slug: string;
  description: string;
  logoUrl?: string;
  coverImageUrl?: string;
  serviceMode: 'delivery' | 'pickup' | 'both';
  catalogMode: 'retail' | 'food' | 'hybrid';
  minOrderAmount?: number;
}) {
  const existing = await prisma.stores.findUnique({ where: { slug: data.slug } });

  if (!existing) {
    return prisma.stores.create({
      data: {
        merchant_id: data.merchantId,
        business_category_id: data.businessCategoryId,
        name: data.name,
        slug: data.slug,
        description: data.description,
        logo_url: data.logoUrl,
        cover_image_url: data.coverImageUrl,
        service_mode: data.serviceMode,
        catalog_mode: data.catalogMode,
        status: 'active',
        min_order_amount: data.minOrderAmount,
        avg_rating: 4.6,
        total_reviews: 120,
      },
    });
  }

  return prisma.stores.update({
    where: { id: existing.id },
    data: {
      merchant_id: data.merchantId,
      business_category_id: data.businessCategoryId,
      name: data.name,
      description: data.description,
      logo_url: data.logoUrl,
      cover_image_url: data.coverImageUrl,
      service_mode: data.serviceMode,
      catalog_mode: data.catalogMode,
      status: 'active',
      min_order_amount: data.minOrderAmount,
      avg_rating: 4.6,
      total_reviews: 120,
    },
  });
}

async function ensureBranch(data: {
  storeId: string;
  addressId: string;
  name: string;
  phone?: string;
  prepTimeMinutes?: number;
}) {
  const existing = await prisma.store_branches.findFirst({
    where: { store_id: data.storeId, name: data.name },
  });

  if (!existing) {
    return prisma.store_branches.create({
      data: {
        store_id: data.storeId,
        address_id: data.addressId,
        name: data.name,
        phone_e164: data.phone,
        status: 'active',
        accepts_orders: true,
        avg_prep_time_minutes: data.prepTimeMinutes ?? 20,
      },
    });
  }

  return prisma.store_branches.update({
    where: { id: existing.id },
    data: {
      address_id: data.addressId,
      phone_e164: data.phone,
      status: 'active',
      accepts_orders: true,
      avg_prep_time_minutes: data.prepTimeMinutes ?? 20,
    },
  });
}

async function ensureCatalogCategory(storeId: string, name: string, sortOrder: number) {
  const slug = slugify(name);
  const existing = await prisma.catalog_categories.findFirst({
    where: { store_id: storeId, slug },
  });

  if (!existing) {
    return prisma.catalog_categories.create({
      data: {
        store_id: storeId,
        name,
        slug,
        sort_order: sortOrder,
        is_active: true,
      },
    });
  }

  return prisma.catalog_categories.update({
    where: { id: existing.id },
    data: {
      name,
      sort_order: sortOrder,
      is_active: true,
    },
  });
}

async function ensureCatalogItem(data: {
  storeId: string;
  categoryId: string;
  itemType: 'retail_product' | 'food_item' | 'combo';
  name: string;
  slug: string;
  description: string;
  imageUrl?: string;
  price: number;
  onOffer?: boolean;
  offerPrice?: number;
  brand?: string;
  unitLabel?: string;
}) {
  const existing = await prisma.catalog_items.findFirst({
    where: { store_id: data.storeId, slug: data.slug },
  });

  if (!existing) {
    return prisma.catalog_items.create({
      data: {
        store_id: data.storeId,
        category_id: data.categoryId,
        item_type: data.itemType,
        name: data.name,
        slug: data.slug,
        description: data.description,
        image_url: data.imageUrl,
        base_price_amount: data.price,
        is_on_offer: Boolean(data.onOffer),
        offer_price_amount: data.offerPrice,
        is_active: true,
        brand: data.brand,
        unit_label: data.unitLabel,
      },
    });
  }

  return prisma.catalog_items.update({
    where: { id: existing.id },
    data: {
      category_id: data.categoryId,
      item_type: data.itemType,
      name: data.name,
      description: data.description,
      image_url: data.imageUrl,
      base_price_amount: data.price,
      is_on_offer: Boolean(data.onOffer),
      offer_price_amount: data.offerPrice,
      is_active: true,
      brand: data.brand,
      unit_label: data.unitLabel,
    },
  });
}

async function ensureBranchCatalogItem(branchId: string, catalogItemId: string, price: number) {
  const existing = await prisma.branch_catalog_items.findFirst({
    where: { branch_id: branchId, catalog_item_id: catalogItemId },
  });

  if (!existing) {
    return prisma.branch_catalog_items.create({
      data: {
        branch_id: branchId,
        catalog_item_id: catalogItemId,
        price_amount: price,
        availability_mode: 'manual',
        is_available: true,
        stock_qty: 100,
      },
    });
  }

  return prisma.branch_catalog_items.update({
    where: { id: existing.id },
    data: {
      price_amount: price,
      availability_mode: 'manual',
      is_available: true,
      stock_qty: existing.stock_qty ?? 100,
    },
  });
}

async function ensureCustomerProfile(userId: string, addressId: string) {
  const profile = await prisma.customer_profiles.findUnique({
    where: { user_id: userId },
  });

  if (!profile) {
    return prisma.customer_profiles.create({
      data: {
        user_id: userId,
        default_address_id: addressId,
      },
    });
  }

  return prisma.customer_profiles.update({
    where: { id: profile.id },
    data: { default_address_id: addressId },
  });
}

async function ensureRiderProfile(userId: string, documentNumber: string, vehicleType: 'bici' | 'moto' | 'auto') {
  const existing = await prisma.rider_profiles.findUnique({
    where: { user_id: userId },
  });

  if (!existing) {
    return prisma.rider_profiles.create({
      data: {
        user_id: userId,
        document_type: 'DNI',
        document_number: documentNumber,
        vehicle_type: vehicleType,
        status: 'active',
        is_online: true,
        is_available: true,
        rating_avg: 4.8,
        total_deliveries: 90,
      },
    });
  }

  return prisma.rider_profiles.update({
    where: { id: existing.id },
    data: {
      status: 'active',
      is_online: true,
      is_available: true,
      rating_avg: 4.8,
    },
  });
}

async function ensurePaymentMethod(code: string, name: string) {
  return prisma.payment_methods.upsert({
    where: { code },
    update: { name, is_active: true },
    create: { code, name, is_active: true },
  });
}

async function ensureOrder(data: {
  orderCode: string;
  customerUserId: string;
  storeId: string;
  branchId: string;
  riderUserId?: string;
  deliveryAddressId: string;
  businessCategorySnapshot: string;
  status:
    | 'created'
    | 'pending_store_acceptance'
    | 'accepted_by_store'
    | 'preparing'
    | 'ready_for_pickup'
    | 'rider_assigned'
    | 'picked_up'
    | 'on_the_way'
    | 'delivered';
  paymentStatus: 'pending' | 'paid';
  fulfillmentStatus:
    | 'pending'
    | 'preparing'
    | 'ready_for_pickup'
    | 'rider_assigned'
    | 'picked_up'
    | 'on_the_way'
    | 'delivered';
  paymentMethodId: string;
  items: Array<{
    catalogItemId: string;
    branchCatalogItemId: string;
    name: string;
    itemType: 'retail_product' | 'food_item' | 'combo';
    unitPrice: number;
    qty: number;
  }>;
  customerName: string;
  customerPhone: string;
  withDelivery: boolean;
}) {
  const existing = await prisma.orders.findUnique({ where: { order_code: data.orderCode } });
  if (existing) return existing;

  const subtotal = data.items.reduce((acc, item) => acc + item.unitPrice * item.qty, 0);
  const deliveryFee = data.withDelivery ? 4.5 : 0;
  const serviceFee = Number((subtotal * 0.05).toFixed(2));
  const total = Number((subtotal + deliveryFee + serviceFee).toFixed(2));

  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const order = await tx.orders.create({
      data: {
        order_code: data.orderCode,
        customer_user_id: data.customerUserId,
        store_id: data.storeId,
        branch_id: data.branchId,
        rider_user_id: data.riderUserId,
        delivery_address_id: data.deliveryAddressId,
        source_channel: 'app',
        order_type: data.withDelivery ? 'delivery' : 'pickup',
        business_category_snapshot: data.businessCategorySnapshot,
        status: data.status,
        payment_status: data.paymentStatus,
        fulfillment_status: data.fulfillmentStatus,
        subtotal_amount: subtotal,
        modifier_total_amount: 0,
        discount_amount: 0,
        delivery_fee_amount: deliveryFee,
        service_fee_amount: serviceFee,
        tip_amount: 0,
        total_amount: total,
        customer_name_snapshot: data.customerName,
        customer_phone_snapshot: data.customerPhone,
        accepted_at: data.status === 'accepted_by_store' || data.status === 'preparing' || data.status === 'ready_for_pickup' || data.status === 'rider_assigned' || data.status === 'picked_up' || data.status === 'on_the_way' || data.status === 'delivered' ? now : null,
        preparing_at: data.status === 'preparing' || data.status === 'ready_for_pickup' || data.status === 'rider_assigned' || data.status === 'picked_up' || data.status === 'on_the_way' || data.status === 'delivered' ? now : null,
        ready_for_pickup_at: data.status === 'ready_for_pickup' || data.status === 'rider_assigned' || data.status === 'picked_up' || data.status === 'on_the_way' || data.status === 'delivered' ? now : null,
        rider_assigned_at: data.status === 'rider_assigned' || data.status === 'picked_up' || data.status === 'on_the_way' || data.status === 'delivered' ? now : null,
        picked_up_at: data.status === 'picked_up' || data.status === 'on_the_way' || data.status === 'delivered' ? now : null,
        delivered_at: data.status === 'delivered' ? now : null,
      },
    });

    for (const item of data.items) {
      const lineTotal = Number((item.unitPrice * item.qty).toFixed(2));
      await tx.order_items.create({
        data: {
          order_id: order.id,
          catalog_item_id: item.catalogItemId,
          branch_catalog_item_id: item.branchCatalogItemId,
          item_type: item.itemType,
          item_name_snapshot: item.name,
          base_unit_price_amount: item.unitPrice,
          modifier_unit_total_amount: 0,
          qty: item.qty,
          line_total_amount: lineTotal,
        },
      });
    }

    await tx.payments.create({
      data: {
        order_id: order.id,
        payment_method_id: data.paymentMethodId,
        provider: 'internal-demo',
        provider_transaction_id: `TX-${data.orderCode}`,
        status: data.paymentStatus === 'paid' ? 'paid' : 'pending',
        amount: total,
        paid_at: data.paymentStatus === 'paid' ? now : null,
      },
    });

    if (data.withDelivery) {
      let riderProfileId: string | null = null;
      if (data.riderUserId) {
        const riderProfile = await tx.rider_profiles.findUnique({ where: { user_id: data.riderUserId } });
        riderProfileId = riderProfile?.id ?? null;
      }

      await tx.deliveries.create({
        data: {
          order_id: order.id,
          rider_profile_id: riderProfileId,
          pickup_branch_id: data.branchId,
          dropoff_address_id: data.deliveryAddressId,
          status: data.status === 'delivered' ? 'delivered' : data.status === 'on_the_way' ? 'on_the_way' : data.status === 'picked_up' ? 'picked_up' : data.status === 'rider_assigned' ? 'assigned' : 'pending_assignment',
          distance_km: 3.2,
          estimated_minutes: 25,
          assigned_at: data.riderUserId ? now : null,
          picked_up_at: data.status === 'picked_up' || data.status === 'on_the_way' || data.status === 'delivered' ? now : null,
          delivered_at: data.status === 'delivered' ? now : null,
        },
      });
    }

    await tx.order_status_history.create({
      data: {
        order_id: order.id,
        old_status: null,
        new_status: data.status,
        changed_by_user_id: null,
        source: 'system',
        notes: 'Pedido demo sembrado automáticamente',
      },
    });

    return order;
  });
}

async function main() {
  console.log('Iniciando seed marketplace profesional...');

  await ensureRole('merchant', 'Merchant Owner', 'Comerciante principal');
  await ensureRole('customer', 'Cliente', 'Cliente final');
  await ensureRole('rider', 'Repartidor', 'Repartidor de ultima milla');

  const farmaciaCat = await ensureBusinessCategory({
    code: 'FARMACIA',
    name: 'Farmacia',
    logo_url: 'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?auto=format&fit=crop&w=400&q=80',
    bg_color: '#E3F2FD',
  });

  const comidaCat = await ensureBusinessCategory({
    code: 'COMIDA',
    name: 'Comida',
    logo_url: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=400&q=80',
    bg_color: '#FFF3E0',
  });

  const tiendaCat = await ensureBusinessCategory({
    code: 'store',
    name: 'Tienda',
    logo_url: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=400&q=80',
    bg_color: '#E8F5E9',
  });

  const boutiqueCat = await ensureBusinessCategory({
    code: 'BOUTIQUE_ROPA',
    name: 'Boutique / Ropa',
    logo_url: 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=400&q=80',
    bg_color: '#F3E5F5',
  });

  const merchantDefinitions = [
    {
      email: 'merchant.mifarma@fastgo.pe',
      firstName: 'Mifarma',
      lastName: 'Admin',
      phone: '+51992000101',
      businessName: 'Botica Mi Farma',
      legalName: 'Botica Mi Farma SAC',
    },
    {
      email: 'merchant.inkafarma@fastgo.pe',
      firstName: 'Inkafarma',
      lastName: 'Admin',
      phone: '+51992000102',
      businessName: 'Inkafarma',
      legalName: 'Inkafarma Peru SAC',
    },
    {
      email: 'merchant.tintomadero@fastgo.pe',
      firstName: 'Tinto',
      lastName: 'Madero',
      phone: '+51992000103',
      businessName: 'Restaurante Tinto Madero',
      legalName: 'Tinto Madero EIRL',
    },
    {
      email: 'merchant.mercachina@fastgo.pe',
      firstName: 'Merca',
      lastName: 'China',
      phone: '+51992000104',
      businessName: 'Mercachina',
      legalName: 'Mercachina SAC',
    },
    {
      email: 'merchant.kiwistore@fastgo.pe',
      firstName: 'Kiwi',
      lastName: 'Store',
      phone: '+51992000105',
      businessName: 'Kiwistore',
      legalName: 'Kiwistore EIRL',
    },
    {
      email: 'merchant.kawai@fastgo.pe',
      firstName: 'Tiendas',
      lastName: 'Kawai',
      phone: '+51992000106',
      businessName: 'Tiendas Kawai',
      legalName: 'Tiendas Kawai SAC',
    },
  ];

  const merchantsByBusinessName = new Map<string, { ownerUserId: string; merchantId: string }>();

  for (const merchantData of merchantDefinitions) {
    const user = await ensureUserWithRole({
      email: merchantData.email,
      firstName: merchantData.firstName,
      lastName: merchantData.lastName,
      phone: merchantData.phone,
      roleCode: 'merchant',
    });
    const merchant = await ensureMerchantProfile(user.id, merchantData.businessName, merchantData.legalName);
    merchantsByBusinessName.set(merchantData.businessName, {
      ownerUserId: user.id,
      merchantId: merchant.id,
    });
  }

  const storeDefinitions = [
    {
      name: 'Botica Mi Farma',
      slug: 'botica-mi-farma',
      businessCategoryId: farmaciaCat.id,
      merchantBusinessName: 'Botica Mi Farma',
      description: 'Medicinas, cuidado personal y bienestar con delivery rapido.',
      logoUrl: 'https://images.unsplash.com/photo-1585435557343-3b092031a831?auto=format&fit=crop&w=400&q=80',
      coverImageUrl: 'https://images.unsplash.com/photo-1471864190281-a93a3070b6de?auto=format&fit=crop&w=1200&q=80',
      serviceMode: 'delivery' as const,
      catalogMode: 'retail' as const,
      minOrderAmount: 15,
      branch: {
        name: 'Mi Farma Centro',
        phone: '+51992010101',
        prepTimeMinutes: 15,
        address: {
          label: 'Sucursal Centro',
          contactName: 'Mi Farma Centro',
          contactPhone: '+51992010101',
          region: 'Huanuco',
          province: 'Leoncio Prado',
          district: 'Rupa-Rupa',
          city: 'Tingo Maria',
          address1: 'Av. Alameda Peru 420',
          reference: 'Frente a la plaza',
          latitude: -9.29658,
          longitude: -75.99998,
        },
      },
      categories: [
        { name: 'Analgesicos', sortOrder: 1 },
        { name: 'Vitaminas', sortOrder: 2 },
        { name: 'Higiene Personal', sortOrder: 3 },
      ],
      items: [
        {
          name: 'Paracetamol 500mg x20',
          category: 'Analgesicos',
          price: 8.5,
          onOffer: true,
          offerPrice: 7.9,
          description: 'Alivio del dolor y fiebre, caja por 20 tabletas.',
          imageUrl: 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&w=900&q=80',
          brand: 'Genfar',
          unitLabel: 'caja',
        },
        {
          name: 'Ibuprofeno 400mg x20',
          category: 'Analgesicos',
          price: 10.9,
          description: 'Antiinflamatorio para dolor muscular y dental.',
          imageUrl: 'https://images.unsplash.com/photo-1626716493137-b67fe9501e76?auto=format&fit=crop&w=900&q=80',
          brand: 'Bayer',
          unitLabel: 'caja',
        },
        {
          name: 'Vitamina C 1g x10',
          category: 'Vitaminas',
          price: 18.0,
          description: 'Tabletas efervescentes para reforzar defensas.',
          imageUrl: 'https://images.unsplash.com/photo-1603398938378-e54eab446dde?auto=format&fit=crop&w=900&q=80',
          brand: 'Redoxon',
          unitLabel: 'caja',
        },
        {
          name: 'Shampoo Anticaspa 400ml',
          category: 'Higiene Personal',
          price: 22.5,
          description: 'Control diario de caspa y cuidado capilar.',
          imageUrl: 'https://images.unsplash.com/photo-1556228578-dd6f4d5f15dd?auto=format&fit=crop&w=900&q=80',
          brand: 'Head & Shoulders',
          unitLabel: 'unidad',
        },
      ],
    },
    {
      name: 'Inkafarma',
      slug: 'inkafarma',
      businessCategoryId: farmaciaCat.id,
      merchantBusinessName: 'Inkafarma',
      description: 'Medicamentos y productos de salud con entrega inmediata.',
      logoUrl: 'https://images.unsplash.com/photo-1579165466991-467135ad3110?auto=format&fit=crop&w=400&q=80',
      coverImageUrl: 'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?auto=format&fit=crop&w=1200&q=80',
      serviceMode: 'delivery' as const,
      catalogMode: 'retail' as const,
      minOrderAmount: 20,
      branch: {
        name: 'Inkafarma Plaza',
        phone: '+51992010202',
        prepTimeMinutes: 15,
        address: {
          label: 'Sucursal Plaza',
          contactName: 'Inkafarma Plaza',
          contactPhone: '+51992010202',
          region: 'Huanuco',
          province: 'Leoncio Prado',
          district: 'Rupa-Rupa',
          city: 'Tingo Maria',
          address1: 'Jr. Chiclayo 215',
          reference: 'Costado de Banco de la Nacion',
          latitude: -9.29531,
          longitude: -75.99861,
        },
      },
      categories: [
        { name: 'Gripales', sortOrder: 1 },
        { name: 'Digestivos', sortOrder: 2 },
        { name: 'Cuidado Infantil', sortOrder: 3 },
      ],
      items: [
        {
          name: 'Antigripal Noche x12',
          category: 'Gripales',
          price: 14.5,
          description: 'Formula nocturna para sintomas de resfrio.',
          imageUrl: 'https://images.unsplash.com/photo-1627483298606-cf7b2d00a00f?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'caja',
        },
        {
          name: 'Jarabe para Tos 120ml',
          category: 'Gripales',
          price: 19.9,
          onOffer: true,
          offerPrice: 17.9,
          description: 'Jarabe expectorante para adultos y adolescentes.',
          imageUrl: 'https://images.unsplash.com/photo-1597764699510-94fca6d0f7a5?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'frasco',
        },
        {
          name: 'Sales de Rehidratacion',
          category: 'Digestivos',
          price: 5.9,
          description: 'Reposicion de electrolitos para deshidratacion leve.',
          imageUrl: 'https://images.unsplash.com/photo-1612276529731-4b21494e6d71?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'sobre',
        },
        {
          name: 'Panales Recien Nacido x36',
          category: 'Cuidado Infantil',
          price: 41.0,
          description: 'Panal hipoalergenico para piel sensible.',
          imageUrl: 'https://images.unsplash.com/photo-1603052875598-6d4f8b8f4f3a?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'paquete',
        },
      ],
    },
    {
      name: 'Restaurante Tinto Madero',
      slug: 'restaurante-tinto-madero',
      businessCategoryId: comidaCat.id,
      merchantBusinessName: 'Restaurante Tinto Madero',
      description: 'Parrillas, criollo y especialidades de la casa.',
      logoUrl: 'https://images.unsplash.com/photo-1559339352-11d035aa65de?auto=format&fit=crop&w=400&q=80',
      coverImageUrl: 'https://images.unsplash.com/photo-1552566626-52f8b828add9?auto=format&fit=crop&w=1200&q=80',
      serviceMode: 'both' as const,
      catalogMode: 'food' as const,
      minOrderAmount: 25,
      branch: {
        name: 'Tinto Madero Principal',
        phone: '+51992010303',
        prepTimeMinutes: 28,
        address: {
          label: 'Local Principal',
          contactName: 'Tinto Madero',
          contactPhone: '+51992010303',
          region: 'Huanuco',
          province: 'Leoncio Prado',
          district: 'Rupa-Rupa',
          city: 'Tingo Maria',
          address1: 'Av. Raymondi 780',
          reference: 'A una cuadra del mercado central',
          latitude: -9.29745,
          longitude: -75.9962,
        },
      },
      categories: [
        { name: 'Entradas', sortOrder: 1 },
        { name: 'Platos de Fondo', sortOrder: 2 },
        { name: 'Bebidas', sortOrder: 3 },
      ],
      items: [
        {
          name: 'Alitas Acevichadas',
          category: 'Entradas',
          price: 24.0,
          onOffer: true,
          offerPrice: 20.0,
          description: 'Alitas crujientes en salsa acevichada de la casa.',
          imageUrl: 'https://images.unsplash.com/photo-1562967914-608f82629710?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'plato',
        },
        {
          name: 'Lomo Saltado Premium',
          category: 'Platos de Fondo',
          price: 34.0,
          description: 'Lomo fino salteado con papas y arroz graneado.',
          imageUrl: 'https://images.unsplash.com/photo-1600891964092-4316c288032e?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'plato',
        },
        {
          name: 'Arroz Chaufa Especial',
          category: 'Platos de Fondo',
          price: 28.0,
          description: 'Chaufa de pollo, cerdo y tortilla en wok.',
          imageUrl: 'https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'plato',
        },
        {
          name: 'Chicha Morada 1L',
          category: 'Bebidas',
          price: 11.0,
          description: 'Bebida artesanal de maiz morado y frutas.',
          imageUrl: 'https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'botella',
        },
      ],
    },
    {
      name: 'Mercachina',
      slug: 'mercachina',
      businessCategoryId: tiendaCat.id,
      merchantBusinessName: 'Mercachina',
      description: 'Minimarket con abarrotes, snacks y productos del hogar.',
      logoUrl: 'https://images.unsplash.com/photo-1601599963565-b7f89f63294b?auto=format&fit=crop&w=400&q=80',
      coverImageUrl: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1200&q=80',
      serviceMode: 'delivery' as const,
      catalogMode: 'retail' as const,
      minOrderAmount: 12,
      branch: {
        name: 'Mercachina Centro',
        phone: '+51992010404',
        prepTimeMinutes: 18,
        address: {
          label: 'Sede Centro',
          contactName: 'Mercachina Centro',
          contactPhone: '+51992010404',
          region: 'Huanuco',
          province: 'Leoncio Prado',
          district: 'Rupa-Rupa',
          city: 'Tingo Maria',
          address1: 'Jr. San Martin 305',
          reference: 'Frente a la notaria',
          latitude: -9.29311,
          longitude: -75.99733,
        },
      },
      categories: [
        { name: 'Abarrotes', sortOrder: 1 },
        { name: 'Snacks', sortOrder: 2 },
        { name: 'Limpieza', sortOrder: 3 },
      ],
      items: [
        {
          name: 'Arroz Superior 5kg',
          category: 'Abarrotes',
          price: 22.5,
          description: 'Arroz graneado ideal para consumo diario.',
          imageUrl: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'bolsa',
        },
        {
          name: 'Aceite Vegetal 1L',
          category: 'Abarrotes',
          price: 10.9,
          description: 'Aceite multiuso para cocina diaria.',
          imageUrl: 'https://images.unsplash.com/photo-1615486363979-7fa1b5cf9b9f?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'botella',
        },
        {
          name: 'Papas Fritas Clasicas 150g',
          category: 'Snacks',
          price: 7.5,
          onOffer: true,
          offerPrice: 6.5,
          description: 'Snack crocante sabor original.',
          imageUrl: 'https://images.unsplash.com/photo-1585238342024-78d387f4a707?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'paquete',
        },
        {
          name: 'Detergente Liquido 2L',
          category: 'Limpieza',
          price: 18.9,
          description: 'Limpieza profunda para ropa blanca y color.',
          imageUrl: 'https://images.unsplash.com/photo-1583947215259-38e31be8751f?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'botella',
        },
      ],
    },
    {
      name: 'Kiwistore',
      slug: 'kiwistore',
      businessCategoryId: tiendaCat.id,
      merchantBusinessName: 'Kiwistore',
      description: 'Tienda de frutas, bebidas saludables y productos fresh.',
      logoUrl: 'https://images.unsplash.com/photo-1615485925600-97237c4fc1ec?auto=format&fit=crop&w=400&q=80',
      coverImageUrl: 'https://images.unsplash.com/photo-1488459716781-31db52582fe9?auto=format&fit=crop&w=1200&q=80',
      serviceMode: 'both' as const,
      catalogMode: 'retail' as const,
      minOrderAmount: 10,
      branch: {
        name: 'Kiwistore Fresh',
        phone: '+51992010505',
        prepTimeMinutes: 16,
        address: {
          label: 'Local Fresh',
          contactName: 'Kiwistore',
          contactPhone: '+51992010505',
          region: 'Huanuco',
          province: 'Leoncio Prado',
          district: 'Rupa-Rupa',
          city: 'Tingo Maria',
          address1: 'Av. Ucayali 540',
          reference: 'Al costado de la universidad',
          latitude: -9.29901,
          longitude: -76.0012,
        },
      },
      categories: [
        { name: 'Frutas y Verduras', sortOrder: 1 },
        { name: 'Bebidas Saludables', sortOrder: 2 },
        { name: 'Hogar y Cocina', sortOrder: 3 },
      ],
      items: [
        {
          name: 'Kiwi Verde 1kg',
          category: 'Frutas y Verduras',
          price: 16.0,
          description: 'Kiwi fresco de temporada, seleccionado.',
          imageUrl: 'https://images.unsplash.com/photo-1619566636858-adf3ef46400b?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'kg',
        },
        {
          name: 'Mix de Frutas 500g',
          category: 'Frutas y Verduras',
          price: 12.5,
          description: 'Mezcla lista para ensalada de frutas.',
          imageUrl: 'https://images.unsplash.com/photo-1610832958506-aa56368176cf?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'bandeja',
        },
        {
          name: 'Jugo Detox 350ml',
          category: 'Bebidas Saludables',
          price: 9.9,
          onOffer: true,
          offerPrice: 8.5,
          description: 'Jugo prensado en frio con pina y apio.',
          imageUrl: 'https://images.unsplash.com/photo-1622484212850-eb596d769edc?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'botella',
        },
        {
          name: 'Tabla de Picar Bamboo',
          category: 'Hogar y Cocina',
          price: 25.0,
          description: 'Tabla resistente para cocina diaria.',
          imageUrl: 'https://images.unsplash.com/photo-1590794056226-79ef3a8147e1?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'unidad',
        },
      ],
    },
    {
      name: 'Tiendas Kawai',
      slug: 'tiendas-kawai',
      businessCategoryId: boutiqueCat.id,
      merchantBusinessName: 'Tiendas Kawai',
      description: 'Papeleria, accesorios y articulos kawaii para regalo.',
      logoUrl: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=400&q=80',
      coverImageUrl: 'https://images.unsplash.com/photo-1521335629791-ce4aec67dd47?auto=format&fit=crop&w=1200&q=80',
      serviceMode: 'delivery' as const,
      catalogMode: 'retail' as const,
      minOrderAmount: 14,
      branch: {
        name: 'Kawai Mall',
        phone: '+51992010606',
        prepTimeMinutes: 20,
        address: {
          label: 'Stand Mall',
          contactName: 'Tiendas Kawai',
          contactPhone: '+51992010606',
          region: 'Huanuco',
          province: 'Leoncio Prado',
          district: 'Rupa-Rupa',
          city: 'Tingo Maria',
          address1: 'Jr. Jose Olaya 180',
          reference: 'Segundo piso del boulevard',
          latitude: -9.29472,
          longitude: -76.00002,
        },
      },
      categories: [
        { name: 'Papeleria Kawaii', sortOrder: 1 },
        { name: 'Accesorios', sortOrder: 2 },
        { name: 'Peluches', sortOrder: 3 },
      ],
      items: [
        {
          name: 'Cuaderno Kawaii A5',
          category: 'Papeleria Kawaii',
          price: 14.0,
          description: 'Cuaderno tapa dura con diseno kawaii.',
          imageUrl: 'https://images.unsplash.com/photo-1455390582262-044cdead277a?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'unidad',
        },
        {
          name: 'Set de Lapiceros Pastel x6',
          category: 'Papeleria Kawaii',
          price: 19.5,
          description: 'Tintas suaves para lettering y notas.',
          imageUrl: 'https://images.unsplash.com/photo-1583485088034-697b5bc54ccd?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'set',
        },
        {
          name: 'Vincha Orejitas Plush',
          category: 'Accesorios',
          price: 16.0,
          description: 'Accesorio suave y comodo para uso diario.',
          imageUrl: 'https://images.unsplash.com/photo-1614251055880-ee96e4803393?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'unidad',
        },
        {
          name: 'Peluche Capibara 30cm',
          category: 'Peluches',
          price: 39.0,
          onOffer: true,
          offerPrice: 34.0,
          description: 'Peluche premium de textura ultra suave.',
          imageUrl: 'https://images.unsplash.com/photo-1545558014-8692077e9b5c?auto=format&fit=crop&w=900&q=80',
          unitLabel: 'unidad',
        },
      ],
    },
  ];

  const storesBySlug = new Map<string, { storeId: string; branchId: string; categoryCode: string }>();
  const itemsByStoreSlug = new Map<string, Array<{ id: string; bciId: string; name: string; itemType: 'retail_product' | 'food_item' | 'combo'; price: number }>>();

  for (const storeDef of storeDefinitions) {
    const merchantInfo = merchantsByBusinessName.get(storeDef.merchantBusinessName);
    if (!merchantInfo) throw new Error(`Merchant no encontrado para ${storeDef.merchantBusinessName}`);

    const store = await ensureStore({
      merchantId: merchantInfo.merchantId,
      businessCategoryId: storeDef.businessCategoryId,
      name: storeDef.name,
      slug: storeDef.slug,
      description: storeDef.description,
      logoUrl: storeDef.logoUrl,
      coverImageUrl: storeDef.coverImageUrl,
      serviceMode: storeDef.serviceMode,
      catalogMode: storeDef.catalogMode,
      minOrderAmount: storeDef.minOrderAmount,
    });

    const address = await ensureAddress(storeDef.branch.address);

    const branch = await ensureBranch({
      storeId: store.id,
      addressId: address.id,
      name: storeDef.branch.name,
      phone: storeDef.branch.phone,
      prepTimeMinutes: storeDef.branch.prepTimeMinutes,
    });

    const categoryMap = new Map<string, string>();
    for (const cat of storeDef.categories) {
      const category = await ensureCatalogCategory(store.id, cat.name, cat.sortOrder);
      categoryMap.set(cat.name, category.id);
    }

    const seededItems: Array<{ id: string; bciId: string; name: string; itemType: 'retail_product' | 'food_item' | 'combo'; price: number }> = [];

    for (const item of storeDef.items) {
      const categoryId = categoryMap.get(item.category);
      if (!categoryId) throw new Error(`Categoria no encontrada ${item.category} en ${storeDef.name}`);

      const itemType = storeDef.catalogMode === 'food' ? 'food_item' : 'retail_product';
      const catalogItem = await ensureCatalogItem({
        storeId: store.id,
        categoryId,
        itemType,
        name: item.name,
        slug: slugify(item.name),
        description: item.description,
        imageUrl: item.imageUrl,
        price: item.price,
        onOffer: item.onOffer,
        offerPrice: item.offerPrice,
        brand: 'brand' in item ? item.brand : undefined,
        unitLabel: item.unitLabel,
      });

      const bci = await ensureBranchCatalogItem(branch.id, catalogItem.id, item.price);

      seededItems.push({
        id: catalogItem.id,
        bciId: bci.id,
        name: catalogItem.name,
        itemType,
        price: item.price,
      });
    }

    const categoryCode =
      storeDef.businessCategoryId === farmaciaCat.id
        ? 'FARMACIA'
        : storeDef.businessCategoryId === comidaCat.id
        ? 'COMIDA'
        : storeDef.businessCategoryId === boutiqueCat.id
        ? 'BOUTIQUE_ROPA'
        : 'store';

    storesBySlug.set(storeDef.slug, {
      storeId: store.id,
      branchId: branch.id,
      categoryCode,
    });

    itemsByStoreSlug.set(storeDef.slug, seededItems);
  }

  const customerDefinitions = [
    {
      email: 'cliente.ana@fastgo.pe',
      firstName: 'Ana',
      lastName: 'Paredes',
      phone: '+51993000101',
      address: {
        label: 'Casa',
        contactName: 'Ana Paredes',
        contactPhone: '+51993000101',
        region: 'Huanuco',
        province: 'Leoncio Prado',
        district: 'Rupa-Rupa',
        city: 'Tingo Maria',
        address1: 'Jr. Huallaga 145',
        reference: 'Puerta verde',
        latitude: -9.29281,
        longitude: -75.99598,
      },
    },
    {
      email: 'cliente.luis@fastgo.pe',
      firstName: 'Luis',
      lastName: 'Rios',
      phone: '+51993000102',
      address: {
        label: 'Departamento',
        contactName: 'Luis Rios',
        contactPhone: '+51993000102',
        region: 'Huanuco',
        province: 'Leoncio Prado',
        district: 'Rupa-Rupa',
        city: 'Tingo Maria',
        address1: 'Av. Amazonas 908',
        reference: 'Tercer piso, dpto 302',
        latitude: -9.30112,
        longitude: -76.00244,
      },
    },
    {
      email: 'cliente.mariela@fastgo.pe',
      firstName: 'Mariela',
      lastName: 'Solis',
      phone: '+51993000103',
      address: {
        label: 'Oficina',
        contactName: 'Mariela Solis',
        contactPhone: '+51993000103',
        region: 'Huanuco',
        province: 'Leoncio Prado',
        district: 'Rupa-Rupa',
        city: 'Tingo Maria',
        address1: 'Jr. Progreso 630',
        reference: 'Oficina 2A',
        latitude: -9.29892,
        longitude: -75.99465,
      },
    },
  ];

  const customers: Array<{ userId: string; name: string; phone: string; addressId: string }> = [];

  for (const customerData of customerDefinitions) {
    const customerUser = await ensureUserWithRole({
      email: customerData.email,
      firstName: customerData.firstName,
      lastName: customerData.lastName,
      phone: customerData.phone,
      roleCode: 'customer',
    });

    const address = await ensureAddress(customerData.address);
    await ensureCustomerProfile(customerUser.id, address.id);

    customers.push({
      userId: customerUser.id,
      name: `${customerData.firstName} ${customerData.lastName}`,
      phone: customerData.phone,
      addressId: address.id,
    });
  }

  const riderOne = await ensureUserWithRole({
    email: 'rider.jose@fastgo.pe',
    firstName: 'Jose',
    lastName: 'Tello',
    phone: '+51994000101',
    roleCode: 'rider',
  });
  const riderTwo = await ensureUserWithRole({
    email: 'rider.carla@fastgo.pe',
    firstName: 'Carla',
    lastName: 'Mendoza',
    phone: '+51994000102',
    roleCode: 'rider',
  });

  await ensureRiderProfile(riderOne.id, '76213451', 'moto');
  await ensureRiderProfile(riderTwo.id, '70124589', 'bici');

  const paymentCash = await ensurePaymentMethod('cash', 'Efectivo');
  const paymentCard = await ensurePaymentMethod('card', 'Tarjeta');
  const paymentYape = await ensurePaymentMethod('yape', 'Yape/Plin');

  for (let i = 0; i < customers.length; i++) {
    const customer = customers[i];
    const targetStoreSlug = ['restaurante-tinto-madero', 'botica-mi-farma', 'mercachina', 'kiwistore', 'inkafarma', 'tiendas-kawai'][i % 6];
    const storeRef = storesBySlug.get(targetStoreSlug);
    const storeItems = itemsByStoreSlug.get(targetStoreSlug);

    if (!storeRef || !storeItems || storeItems.length < 2) continue;

    const itemA = storeItems[0];
    const itemB = storeItems[1];

    await ensureOrder({
      orderCode: `FG-DEMO-10${i + 1}`,
      customerUserId: customer.userId,
      storeId: storeRef.storeId,
      branchId: storeRef.branchId,
      riderUserId: i % 2 === 0 ? riderOne.id : riderTwo.id,
      deliveryAddressId: customer.addressId,
      businessCategorySnapshot: storeRef.categoryCode,
      status: i === 0 ? 'delivered' : i === 1 ? 'rider_assigned' : 'preparing',
      paymentStatus: i === 0 ? 'paid' : 'pending',
      fulfillmentStatus: i === 0 ? 'delivered' : i === 1 ? 'rider_assigned' : 'preparing',
      paymentMethodId: i % 3 === 0 ? paymentCash.id : i % 3 === 1 ? paymentCard.id : paymentYape.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      withDelivery: true,
      items: [
        {
          catalogItemId: itemA.id,
          branchCatalogItemId: itemA.bciId,
          name: itemA.name,
          itemType: itemA.itemType,
          unitPrice: itemA.price,
          qty: 1,
        },
        {
          catalogItemId: itemB.id,
          branchCatalogItemId: itemB.bciId,
          name: itemB.name,
          itemType: itemB.itemType,
          unitPrice: itemB.price,
          qty: 2,
        },
      ],
    });
  }

  for (const customer of customers) {
    const favoriteTargets = ['restaurante-tinto-madero', 'botica-mi-farma', 'kiwistore'];
    for (const slug of favoriteTargets) {
      const storeRef = storesBySlug.get(slug);
      if (!storeRef) continue;

      const existingFav = await prisma.customer_favorites.findFirst({
        where: {
          user_id: customer.userId,
          store_id: storeRef.storeId,
        },
      });

      if (!existingFav) {
        await prisma.customer_favorites.create({
          data: {
            user_id: customer.userId,
            store_id: storeRef.storeId,
          },
        });
      }
    }
  }

  const counts = await Promise.all([
    prisma.business_categories.count(),
    prisma.stores.count(),
    prisma.store_branches.count(),
    prisma.catalog_categories.count(),
    prisma.catalog_items.count(),
    prisma.branch_catalog_items.count(),
    prisma.users.count(),
    prisma.customer_profiles.count(),
    prisma.rider_profiles.count(),
    prisma.orders.count(),
  ]);

  console.log('Seed marketplace completado.');
  console.log(`Categorias de negocio: ${counts[0]}`);
  console.log(`Tiendas: ${counts[1]}`);
  console.log(`Sucursales: ${counts[2]}`);
  console.log(`Categorias de catalogo: ${counts[3]}`);
  console.log(`Productos: ${counts[4]}`);
  console.log(`Productos por sucursal: ${counts[5]}`);
  console.log(`Usuarios: ${counts[6]}`);
  console.log(`Perfiles cliente: ${counts[7]}`);
  console.log(`Perfiles rider: ${counts[8]}`);
  console.log(`Pedidos: ${counts[9]}`);
  console.log(`Password por defecto para cuentas nuevas: ${DEFAULT_PASSWORD}`);
}

main()
  .catch((error) => {
    console.error('Error en seed marketplace:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
