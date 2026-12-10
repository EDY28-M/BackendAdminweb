import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

const DEFAULT_PASSWORD = 'Fastgo2026!';
const TARGET_PRODUCTS_PER_STORE = 170;
const TARGET_RIDERS = 25;

const PHARMACY_IMAGE_POOL = [
  'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&w=1200&q=80',
  'https://images.unsplash.com/photo-1626716493137-b67fe9501e76?auto=format&fit=crop&w=1200&q=80',
  'https://images.unsplash.com/photo-1603398938378-e54eab446dde?auto=format&fit=crop&w=1200&q=80',
  'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?auto=format&fit=crop&w=1200&q=80',
  'https://images.unsplash.com/photo-1471864190281-a93a3070b6de?auto=format&fit=crop&w=1200&q=80',
  'https://images.unsplash.com/photo-1579165466991-467135ad3110?auto=format&fit=crop&w=1200&q=80',
];

function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function imageUrl(label: string): string {
  const seed = encodeURIComponent(slugify(label) || 'producto');
  return `https://picsum.photos/seed/${seed}/900/900`;
}

async function ensureRole(code: string, name: string, description: string) {
  return prisma.roles.upsert({
    where: { code },
    update: { name, description },
    create: { code, name, description },
  });
}

async function ensurePlatformUserRole(userId: string, roleCode: string) {
  const role = await prisma.roles.findUnique({ where: { code: roleCode } });
  if (!role) throw new Error(`Role not found: ${roleCode}`);

  const existing = await prisma.user_roles.findFirst({
    where: {
      user_id: userId,
      role_id: role.id,
      scope_type: 'platform',
      scope_id: null,
    },
  });

  if (!existing) {
    await prisma.user_roles.create({
      data: {
        user_id: userId,
        role_id: role.id,
        scope_type: 'platform',
        scope_id: null,
      },
    });
  }
}

async function ensureUser(data: {
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  roleCode: string;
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
        status: 'active',
        password_hash: user.password_hash ?? passwordHash,
      },
    });
  }

  await ensurePlatformUserRole(user.id, data.roleCode);
  return user;
}

async function ensureBusinessCategory(code: string, name: string, color: string) {
  return prisma.business_categories.upsert({
    where: { code },
    update: {
      name,
      is_active: true,
      logo_url: imageUrl(name),
      bg_color: color,
    },
    create: {
      code,
      name,
      is_active: true,
      logo_url: imageUrl(name),
      bg_color: color,
    },
  });
}

async function ensureMerchant(ownerUserId: string, businessName: string, legalName: string) {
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

  const merchantUser = await prisma.merchant_users.findFirst({
    where: { merchant_id: merchant.id, user_id: ownerUserId },
  });
  if (!merchantUser) {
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
  contactName: string;
  contactPhone: string;
  region: string;
  province: string;
  district: string;
  city: string;
  address1: string;
  reference: string;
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
  name: string;
  slug: string;
  merchantId: string;
  businessCategoryId: string;
  serviceMode: 'delivery' | 'pickup' | 'both';
  catalogMode: 'retail' | 'food' | 'hybrid';
  description: string;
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
        logo_url: imageUrl(data.name),
        cover_image_url: imageUrl(`${data.name} portada`),
        service_mode: data.serviceMode,
        catalog_mode: data.catalogMode,
        status: 'active',
        min_order_amount: 12,
        avg_rating: 4.7,
        total_reviews: 180,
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
      logo_url: imageUrl(data.name),
      cover_image_url: imageUrl(`${data.name} portada`),
      service_mode: data.serviceMode,
      catalog_mode: data.catalogMode,
      status: 'active',
      min_order_amount: 12,
      avg_rating: 4.7,
      total_reviews: 180,
    },
  });
}

async function ensureBranch(storeId: string, name: string, addressId: string, phone: string, prepTime: number) {
  const existing = await prisma.store_branches.findFirst({
    where: { store_id: storeId, name },
  });

  if (!existing) {
    return prisma.store_branches.create({
      data: {
        store_id: storeId,
        address_id: addressId,
        name,
        phone_e164: phone,
        status: 'active',
        accepts_orders: true,
        avg_prep_time_minutes: prepTime,
      },
    });
  }

  return prisma.store_branches.update({
    where: { id: existing.id },
    data: {
      address_id: addressId,
      phone_e164: phone,
      status: 'active',
      accepts_orders: true,
      avg_prep_time_minutes: prepTime,
    },
  });
}

async function ensureCatalogCategories(storeId: string, categoryNames: string[]) {
  const result: Array<{ id: string; name: string }> = [];

  for (let i = 0; i < categoryNames.length; i++) {
    const name = categoryNames[i];
    const slug = slugify(name);

    const existing = await prisma.catalog_categories.findFirst({
      where: { store_id: storeId, slug },
    });

    if (!existing) {
      const created = await prisma.catalog_categories.create({
        data: {
          store_id: storeId,
          name,
          slug,
          sort_order: i + 1,
          is_active: true,
        },
      });
      result.push({ id: created.id, name: created.name });
    } else {
      const updated = await prisma.catalog_categories.update({
        where: { id: existing.id },
        data: { name, sort_order: i + 1, is_active: true },
      });
      result.push({ id: updated.id, name: updated.name });
    }
  }

  return result;
}

async function ensureProductsForStore(data: {
  storeId: string;
  storeSlug: string;
  storeName: string;
  branchId: string;
  catalogMode: 'retail' | 'food' | 'hybrid';
  categoryIds: string[];
}) {
  const existingCount = await prisma.catalog_items.count({ where: { store_id: data.storeId } });

  if (existingCount < TARGET_PRODUCTS_PER_STORE) {
    const missing = TARGET_PRODUCTS_PER_STORE - existingCount;
    const rows = [] as Array<{
      store_id: string;
      category_id: string;
      item_type: 'retail_product' | 'food_item' | 'combo';
      name: string;
      slug: string;
      description: string;
      image_url: string;
      base_price_amount: number;
      is_on_offer: boolean;
      offer_price_amount: number | null;
      is_active: boolean;
      brand: string;
      unit_label: string;
    }>;

    for (let i = 1; i <= missing; i++) {
      const idx = existingCount + i;
      const itemType = data.catalogMode === 'food' ? 'food_item' : 'retail_product';
      const categoryId = data.categoryIds[idx % data.categoryIds.length];
      const basePrice = Number((5 + (idx % 90) + 0.9).toFixed(2));
      const isOffer = idx % 7 === 0;
      const offerPrice = isOffer ? Number((basePrice * 0.88).toFixed(2)) : null;
      const name = `${data.storeName} Producto ${idx}`;
      const slug = `${data.storeSlug}-producto-${idx}`;

      rows.push({
        store_id: data.storeId,
        category_id: categoryId,
        item_type: itemType,
        name,
        slug,
        description: `Producto ${idx} disponible en ${data.storeName}.`,
        image_url: imageUrl(name),
        base_price_amount: basePrice,
        is_on_offer: isOffer,
        offer_price_amount: offerPrice,
        is_active: true,
        brand: data.storeName,
        unit_label: data.catalogMode === 'food' ? 'plato' : 'unidad',
      });
    }

    for (let start = 0; start < rows.length; start += 200) {
      const chunk = rows.slice(start, start + 200);
      await prisma.catalog_items.createMany({
        data: chunk,
        skipDuplicates: true,
      });
    }
  }

  // Corrige imagenes en todos los productos para asegurar que la app siempre renderice.
  const allItems = await prisma.catalog_items.findMany({
    where: { store_id: data.storeId },
    select: { id: true, name: true, image_url: true, base_price_amount: true },
  });

  for (const item of allItems) {
    if (!item.image_url || !item.image_url.startsWith('https://')) {
      await prisma.catalog_items.update({
        where: { id: item.id },
        data: { image_url: imageUrl(item.name) },
      });
    }

    const existingBci = await prisma.branch_catalog_items.findFirst({
      where: { branch_id: data.branchId, catalog_item_id: item.id },
      select: { id: true },
    });

    if (!existingBci) {
      await prisma.branch_catalog_items.create({
        data: {
          branch_id: data.branchId,
          catalog_item_id: item.id,
          price_amount: Number(item.base_price_amount),
          availability_mode: 'manual',
          is_available: true,
          stock_qty: 200,
        },
      });
    }
  }
}

async function ensurePharmacyImagesUseStableLinks() {
  const pharmacyStores = await prisma.stores.findMany({
    where: { business_categories: { code: 'FARMACIA' } },
    select: { id: true, name: true },
  });

  for (const store of pharmacyStores) {
    const items = await prisma.catalog_items.findMany({
      where: { store_id: store.id },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const realImage = PHARMACY_IMAGE_POOL[i % PHARMACY_IMAGE_POOL.length];
      await prisma.catalog_items.update({
        where: { id: item.id },
        data: { image_url: realImage },
      });
    }
  }
}

async function ensureRiders(targetCount: number) {
  const existingRiders = await prisma.rider_profiles.count();

  for (let i = existingRiders + 1; i <= targetCount; i++) {
    const user = await ensureUser({
      email: `rider${String(i).padStart(2, '0')}@fastgo.pe`,
      firstName: `Rider${i}`,
      lastName: 'FastGo',
      phone: `+519941${String(i).padStart(5, '0')}`,
      roleCode: 'rider',
    });

    const profile = await prisma.rider_profiles.findUnique({ where: { user_id: user.id } });
    if (!profile) {
      await prisma.rider_profiles.create({
        data: {
          user_id: user.id,
          document_type: 'DNI',
          document_number: `${70000000 + i}`,
          vehicle_type: i % 3 === 0 ? 'bici' : i % 2 === 0 ? 'moto' : 'auto',
          status: 'active',
          is_online: true,
          is_available: true,
          rating_avg: 4.6,
          total_deliveries: 40 + i,
        },
      });
    }
  }
}

async function validatePharmacyImageLinks() {
  const rows = await prisma.$queryRaw<Array<{ image_url: string }>>`
    SELECT ci.image_url
    FROM catalog_items ci
    JOIN stores s ON s.id = ci.store_id
    JOIN business_categories bc ON bc.id = s.business_category_id
    WHERE bc.code = 'FARMACIA'
      AND ci.image_url IS NOT NULL
    LIMIT 150
  `;

  let ok = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      const res = await fetch(row.image_url, { method: 'HEAD' });
      if (res.ok) ok += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
  }

  return { checked: rows.length, ok, failed };
}

async function main() {
  console.log('Seed escalado: tiendas, productos, riders e imagenes estables...');

  await ensureRole('merchant', 'Merchant Owner', 'Comerciante');
  await ensureRole('customer', 'Cliente', 'Cliente final');
  await ensureRole('rider', 'Repartidor', 'Repartidor de ultima milla');

  const categoryFarmacia = await ensureBusinessCategory('FARMACIA', 'Farmacia', '#E3F2FD');
  const categoryComida = await ensureBusinessCategory('COMIDA', 'Comida', '#FFF3E0');
  const categoryTienda = await ensureBusinessCategory('store', 'Tienda', '#E8F5E9');
  const categoryBoutique = await ensureBusinessCategory('BOUTIQUE_ROPA', 'Boutique / Ropa', '#F3E5F5');

  const storesConfig = [
    { name: 'Botica Mi Farma', slug: 'botica-mi-farma', merchantEmail: 'merchant.mifarma@fastgo.pe', categoryId: categoryFarmacia.id, serviceMode: 'delivery' as const, catalogMode: 'retail' as const, description: 'Salud y bienestar con despacho rapido.', categories: ['Medicinas', 'Vitaminas', 'Cuidado Personal', 'Bebe', 'Primeros Auxilios'] },
    { name: 'Inkafarma', slug: 'inkafarma', merchantEmail: 'merchant.inkafarma@fastgo.pe', categoryId: categoryFarmacia.id, serviceMode: 'delivery' as const, catalogMode: 'retail' as const, description: 'Medicamentos y productos de salud.', categories: ['Recetados', 'OTC', 'Digestivo', 'Gripales', 'Higiene'] },
    { name: 'Restaurante Tinto Madero', slug: 'restaurante-tinto-madero', merchantEmail: 'merchant.tintomadero@fastgo.pe', categoryId: categoryComida.id, serviceMode: 'both' as const, catalogMode: 'food' as const, description: 'Parrillas y platos de autor.', categories: ['Entradas', 'Fondos', 'Bebidas', 'Postres', 'Combos'] },
    { name: 'Mercachina', slug: 'mercachina', merchantEmail: 'merchant.mercachina@fastgo.pe', categoryId: categoryTienda.id, serviceMode: 'delivery' as const, catalogMode: 'retail' as const, description: 'Abarrotes y hogar.', categories: ['Abarrotes', 'Snacks', 'Limpieza', 'Bebidas', 'Mascotas'] },
    { name: 'Kiwistore', slug: 'kiwistore', merchantEmail: 'merchant.kiwistore@fastgo.pe', categoryId: categoryTienda.id, serviceMode: 'both' as const, catalogMode: 'retail' as const, description: 'Fresco y saludable.', categories: ['Frutas', 'Verduras', 'Jugos', 'Organicos', 'Hogar'] },
    { name: 'Tiendas Kawai', slug: 'tiendas-kawai', merchantEmail: 'merchant.kawai@fastgo.pe', categoryId: categoryBoutique.id, serviceMode: 'delivery' as const, catalogMode: 'retail' as const, description: 'Accesorios y papeleria kawaii.', categories: ['Papeleria', 'Accesorios', 'Peluches', 'Decoracion', 'Regalos'] },
    { name: 'Botica Salud Plus', slug: 'botica-salud-plus', merchantEmail: 'merchant.saludplus@fastgo.pe', categoryId: categoryFarmacia.id, serviceMode: 'delivery' as const, catalogMode: 'retail' as const, description: 'Farmacia 24/7 y cuidado de la familia.', categories: ['Farmacos', 'Vitaminas', 'Dermocosmetica', 'Infantil', 'Adulto Mayor'] },
    { name: 'Super Market Don Pepe', slug: 'super-market-don-pepe', merchantEmail: 'merchant.donpepe@fastgo.pe', categoryId: categoryTienda.id, serviceMode: 'both' as const, catalogMode: 'retail' as const, description: 'Supermercado completo para el hogar.', categories: ['Despensa', 'Carnes', 'Bebidas', 'Lacteos', 'Limpieza'] },
    { name: 'Pizza Norte', slug: 'pizza-norte', merchantEmail: 'merchant.pizzanorte@fastgo.pe', categoryId: categoryComida.id, serviceMode: 'delivery' as const, catalogMode: 'food' as const, description: 'Pizzas artesanales y combos.', categories: ['Pizzas', 'Pastas', 'Bebidas', 'Postres', 'Combos'] },
    { name: 'Moda Urbana 360', slug: 'moda-urbana-360', merchantEmail: 'merchant.moda360@fastgo.pe', categoryId: categoryBoutique.id, serviceMode: 'delivery' as const, catalogMode: 'retail' as const, description: 'Moda urbana para jovenes y adultos.', categories: ['Polos', 'Casacas', 'Zapatos', 'Accesorios', 'Ofertas'] },
  ];

  let storeIndex = 0;
  for (const cfg of storesConfig) {
    storeIndex += 1;
    const merchantUser = await ensureUser({
      email: cfg.merchantEmail,
      firstName: cfg.name.split(' ')[0],
      lastName: 'Admin',
      phone: `+5199309${String(storeIndex).padStart(4, '0')}`,
      roleCode: 'merchant',
    });

    const merchant = await ensureMerchant(merchantUser.id, cfg.name, `${cfg.name} SAC`);

    const store = await ensureStore({
      name: cfg.name,
      slug: cfg.slug,
      merchantId: merchant.id,
      businessCategoryId: cfg.categoryId,
      serviceMode: cfg.serviceMode,
      catalogMode: cfg.catalogMode,
      description: cfg.description,
    });

    const address = await ensureAddress({
      label: 'Principal',
      contactName: cfg.name,
      contactPhone: `+5199609${String(storeIndex).padStart(4, '0')}`,
      region: 'Huanuco',
      province: 'Leoncio Prado',
      district: 'Rupa-Rupa',
      city: 'Tingo Maria',
      address1: `Av. Comercial ${200 + storeIndex}`,
      reference: 'Zona centrica',
      latitude: -9.3001 + storeIndex * 0.0005,
      longitude: -76.0002 + storeIndex * 0.0005,
    });

    const branch = await ensureBranch(
      store.id,
      `${cfg.name} Principal`,
      address.id,
      `+5199709${String(storeIndex).padStart(4, '0')}`,
      cfg.catalogMode === 'food' ? 25 : 15,
    );

    const catalogCategories = await ensureCatalogCategories(store.id, cfg.categories);

    await ensureProductsForStore({
      storeId: store.id,
      storeSlug: cfg.slug,
      storeName: cfg.name,
      branchId: branch.id,
      catalogMode: cfg.catalogMode,
      categoryIds: catalogCategories.map((c) => c.id),
    });
  }

  await ensurePharmacyImagesUseStableLinks();
  await ensureRiders(TARGET_RIDERS);

  const validation = await validatePharmacyImageLinks();

  const totals = await Promise.all([
    prisma.stores.count(),
    prisma.catalog_items.count(),
    prisma.branch_catalog_items.count(),
    prisma.rider_profiles.count(),
    prisma.users.count(),
  ]);

  console.log('Seed escalado completado.');
  console.log(`Tiendas totales: ${totals[0]}`);
  console.log(`Productos totales: ${totals[1]}`);
  console.log(`Productos por sucursal: ${totals[2]}`);
  console.log(`Riders totales: ${totals[3]}`);
  console.log(`Usuarios totales: ${totals[4]}`);
  console.log(`Validacion imagenes farmacia: checked=${validation.checked}, ok=${validation.ok}, failed=${validation.failed}`);
  console.log(`Password para cuentas creadas: ${DEFAULT_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error('Error seed escalado:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
