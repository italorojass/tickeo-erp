/**
 * Datos de demostración: un comercio de ropa (con tallas y colores) y una
 * ferretería (productos simples), que entre los dos cubren los dos modos en que
 * se usa el catálogo.
 *
 *   pnpm db:seed
 */
import { PrismaClient, MovementType } from '@prisma/client';
import * as argon2 from 'argon2';
import { buildInternalBarcode, checkDigit, toCostUnits } from '@tickeo/shared';

const prisma = new PrismaClient();

/** Genera un EAN-13 válido y estable a partir de un número. */
function ean(n: number): string {
  const body = '780' + String(n).padStart(9, '0');
  return body + checkDigit(body);
}

async function main(): Promise<void> {
  console.log('Limpiando datos anteriores...');
  await prisma.tenant.deleteMany();

  const password = await argon2.hash('tickeo2026', { type: argon2.argon2id });

  // ---------------------------------------------------------------- ropa
  const ropa = await prisma.tenant.create({
    data: {
      rut: '76.123.456-0',
      razonSocial: 'Comercializadora Vestir SpA',
      nombreFantasia: 'Vestir Ñuñoa',
      giro: 'Venta al por menor de prendas de vestir',
      direccion: 'Av. Irarrázaval 2450',
      comuna: 'Ñuñoa',
      ciudad: 'Santiago',
      users: {
        create: [
          { email: 'dueno@vestir.cl', nombre: 'Italo Rojas', rol: 'OWNER', passwordHash: password },
          { email: 'jefe@vestir.cl', nombre: 'Carolina Pérez', rol: 'ADMIN', passwordHash: password },
          { email: 'bodega@vestir.cl', nombre: 'Luis Contreras', rol: 'BODEGUERO', passwordHash: password },
          { email: 'caja@vestir.cl', nombre: 'Daniela Soto', rol: 'CAJERO', passwordHash: password },
        ],
      },
      locations: {
        create: [
          { nombre: 'Tienda Ñuñoa', tipo: 'STORE', esPrincipal: true, direccion: 'Av. Irarrázaval 2450' },
          { nombre: 'Bodega Macul', tipo: 'WAREHOUSE', direccion: 'Av. Macul 3200' },
        ],
      },
      categories: { create: [{ nombre: 'Poleras' }, { nombre: 'Pantalones' }, { nombre: 'Accesorios' }] },
      suppliers: {
        create: [
          { razonSocial: 'Textiles del Pacífico Ltda.', rut: '77.456.789-5', email: 'ventas@textilespacifico.cl' },
          { razonSocial: 'Importadora Andina SpA', rut: '78.987.654-1', email: 'contacto@impandina.cl' },
        ],
      },
    },
    include: { locations: true, categories: true, users: true, suppliers: true },
  });

  const tienda = ropa.locations.find((l) => l.esPrincipal)!;
  const bodega = ropa.locations.find((l) => !l.esPrincipal)!;
  const bodeguero = ropa.users.find((u) => u.rol === 'BODEGUERO')!;
  const catPoleras = ropa.categories.find((c) => c.nombre === 'Poleras')!;
  const catPantalones = ropa.categories.find((c) => c.nombre === 'Pantalones')!;

  let seq = 1;
  const tallas = ['S', 'M', 'L', 'XL'];

  const polera = await prisma.product.create({
    data: {
      tenantId: ropa.id,
      nombre: 'Polera Oversize Algodón',
      marca: 'Vestir',
      categoryId: catPoleras.id,
      tipo: 'VARIANT',
      variants: {
        create: ['Negro', 'Blanco'].flatMap((color) =>
          tallas.map((talla) => ({
            tenantId: ropa.id,
            sku: `POL-OVS-${color.slice(0, 3).toUpperCase()}-${talla}`,
            barcode: ean(seq++),
            nombre: `${color} / ${talla}`,
            atributos: { color, talla },
            precioVenta: 14990,
            stockMinimo: 4,
          })),
        ),
      },
    },
    include: { variants: true },
  });

  const jeans = await prisma.product.create({
    data: {
      tenantId: ropa.id,
      nombre: 'Jeans Recto Tiro Medio',
      marca: 'Andina',
      categoryId: catPantalones.id,
      tipo: 'VARIANT',
      variants: {
        create: ['38', '40', '42', '44'].map((talla) => ({
          tenantId: ropa.id,
          sku: `JEA-REC-${talla}`,
          barcode: ean(seq++),
          nombre: `Talla ${talla}`,
          atributos: { talla },
          precioVenta: 29990,
          stockMinimo: 3,
        })),
      },
    },
    include: { variants: true },
  });

  // Producto sin código de fábrica: recibe uno interno con prefijo 29.
  const bolsa = await prisma.product.create({
    data: {
      tenantId: ropa.id,
      nombre: 'Bolsa de tela reutilizable',
      tipo: 'SIMPLE',
      variants: {
        create: [{
          tenantId: ropa.id,
          sku: 'BOLSA-TELA',
          barcode: buildInternalBarcode(1),
          precioVenta: 1990,
          stockMinimo: 20,
        }],
      },
    },
    include: { variants: true },
  });
  await prisma.sequence.create({ data: { tenantId: ropa.id, name: 'barcode', value: 1 } });

  // ---------------------------------------------------------------- stock inicial
  // Se escribe por el mismo camino que usaría la aplicación, para que el libro
  // mayor quede consistente desde el primer movimiento.
  const inicial: { variantId: string; locationId: string; cantidad: number; costo: number }[] = [];
  polera.variants.forEach((v, i) => {
    inicial.push({ variantId: v.id, locationId: tienda.id, cantidad: [12, 8, 6, 2, 9, 5, 3, 1][i] ?? 5, costo: 6200 });
    inicial.push({ variantId: v.id, locationId: bodega.id, cantidad: 20, costo: 6200 });
  });
  jeans.variants.forEach((v, i) => {
    inicial.push({ variantId: v.id, locationId: tienda.id, cantidad: [5, 7, 2, 1][i] ?? 3, costo: 13500 });
  });
  inicial.push({ variantId: bolsa.variants[0].id, locationId: tienda.id, cantidad: 60, costo: 540 });

  for (const it of inicial) {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "stock_levels" ("id","tenantId","variantId","locationId","cantidad","costoPromedio","actualizadoEn")
        VALUES (gen_random_uuid()::text, ${ropa.id}, ${it.variantId}, ${it.locationId}, 0, 0, NOW())
        ON CONFLICT ("variantId","locationId") DO NOTHING`;
      await tx.stockMovement.create({
        data: {
          tenantId: ropa.id, variantId: it.variantId, locationId: it.locationId,
          tipo: MovementType.INITIAL, cantidad: it.cantidad, costoUnitario: toCostUnits(it.costo),
          saldoCantidad: it.cantidad, saldoCostoPromedio: toCostUnits(it.costo),
          motivo: 'Carga inicial de inventario', userId: bodeguero.id,
        },
      });
      await tx.stockLevel.update({
        where: { variantId_locationId: { variantId: it.variantId, locationId: it.locationId } },
        data: { cantidad: it.cantidad, costoPromedio: toCostUnits(it.costo) },
      });
      await tx.productVariant.update({
        where: { id: it.variantId },
        data: { costoPromedio: toCostUnits(it.costo) },
      });
    });
  }

  // ---------------------------------------------------------------- ferretería
  const ferreteria = await prisma.tenant.create({
    data: {
      rut: '77.555.444-6',
      razonSocial: 'Ferretería El Clavo Ltda.',
      nombreFantasia: 'El Clavo',
      giro: 'Venta de artículos de ferretería',
      comuna: 'Maipú',
      ciudad: 'Santiago',
      users: { create: [{ email: 'dueno@elclavo.cl', nombre: 'Rosa Fuentes', rol: 'OWNER', passwordHash: password }] },
      locations: { create: [{ nombre: 'Local Maipú', tipo: 'STORE', esPrincipal: true }] },
      categories: { create: [{ nombre: 'Herramientas' }, { nombre: 'Fijaciones' }] },
    },
    include: { locations: true, categories: true },
  });

  await prisma.product.create({
    data: {
      tenantId: ferreteria.id,
      nombre: 'Taladro percutor 650W',
      marca: 'Bauker',
      categoryId: ferreteria.categories[0].id,
      tipo: 'SIMPLE',
      variants: { create: [{ tenantId: ferreteria.id, sku: 'TAL-650', barcode: ean(9001), precioVenta: 49990, stockMinimo: 2 }] },
    },
  });

  console.log(`
Listo.

  Vestir Ñuñoa      ${ropa.rut}
    dueno@vestir.cl     OWNER       ve y hace todo
    jefe@vestir.cl      ADMIN       ajusta stock y mermas
    bodega@vestir.cl    BODEGUERO   recibe y cuenta, no ajusta
    caja@vestir.cl      CAJERO      solo consulta

  Ferretería El Clavo  ${ferreteria.rut}
    dueno@elclavo.cl    OWNER

  Contraseña para todos: tickeo2026

  ${polera.variants.length + jeans.variants.length + 2} variantes cargadas.
  Prueba el escáner con el código ${polera.variants[0].barcode} (${polera.variants[0].nombre}).
`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
