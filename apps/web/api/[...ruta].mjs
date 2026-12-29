/**
 * API de demostración para el despliegue de la interfaz.
 *
 * Responde los mismos endpoints y las mismas formas que el NestJS real, con
 * datos en memoria, para poder recorrer la aplicación desplegada sin base de
 * datos. No es el backend: ese vive en apps/api y necesita PostgreSQL.
 *
 * El estado vive en el proceso de la función, así que vuelve al punto de
 * partida cada vez que la función arranca en frío. Para una demostración eso
 * alcanza, y además garantiza que cada visita empiece limpia.
 */

const SCALE = 1000;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (c) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(c)}.sig`;

const loc = [
  { id: 'L1', nombre: 'Tienda Ñuñoa', tipo: 'STORE', esPrincipal: true, activo: true },
  { id: 'L2', nombre: 'Bodega Macul', tipo: 'WAREHOUSE', esPrincipal: false, activo: true },
];

/** EAN-13 con dígito verificador de verdad: el lector valida y rechazaría uno falso. */
const cd = (b) => { let s = 0; for (let i = b.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) s += +b[i] * w; return (10 - (s % 10)) % 10; };
const ean = (n) => { const b = '780' + String(n).padStart(9, '0'); return b + cd(b); };

let seq = 1;
const mk = (prod, nom, precio, min, niveles) => {
  const id = 'V' + seq;
  const barcode = ean(seq++);
  return { id, sku: `SKU-${id}`, barcode, nombre: nom, precioVenta: precio, costoPromedio: Math.round(precio * 0.42) * SCALE, stockMinimo: min, activo: true, productName: prod, levels: niveles };
};

const productos = [
  { id: 'P1', nombre: 'Polera Oversize Algodón', marca: 'Vestir', unidad: 'UN', afectoIva: true, activo: true, tipo: 'VARIANT', category: { id: 'C1', nombre: 'Poleras' },
    variants: [mk('Polera Oversize Algodón', 'Negro / S', 14990, 4, [{ locationId: 'L1', cantidad: 12 }, { locationId: 'L2', cantidad: 20 }]),
               mk('Polera Oversize Algodón', 'Negro / M', 14990, 4, [{ locationId: 'L1', cantidad: 2 }]),
               mk('Polera Oversize Algodón', 'Blanco / M', 14990, 4, [{ locationId: 'L1', cantidad: 0 }])] },
  { id: 'P2', nombre: 'Jeans Recto Tiro Medio', marca: 'Andina', unidad: 'UN', afectoIva: true, activo: true, tipo: 'VARIANT', category: { id: 'C2', nombre: 'Pantalones' },
    variants: [mk('Jeans Recto Tiro Medio', 'Talla 40', 29990, 3, [{ locationId: 'L1', cantidad: 7 }])] },
  { id: 'P3', nombre: 'Bolsa de tela reutilizable', unidad: 'UN', afectoIva: true, activo: true, tipo: 'SIMPLE', category: null,
    variants: [mk('Bolsa de tela reutilizable', null, 1990, 20, [{ locationId: 'L1', cantidad: 60 }])] },
];
const todas = () => productos.flatMap((p) => p.variants);

const movimientos = todas().slice(0, 6).map((v, i) => ({
  id: 'M' + i, tipo: i % 2 ? 'RECEIPT' : 'SALE', cantidad: i % 2 ? 10 : -2,
  costoUnitario: v.costoPromedio, saldoCantidad: 10 + i, motivo: null,
  createdAt: new Date(Date.now() - i * 36e5).toISOString(),
  variant: { sku: v.sku, nombre: v.nombre, product: { nombre: v.productName } },
  location: { nombre: 'Tienda Ñuñoa' }, user: { nombre: 'Luis Contreras' },
}));

const conteos = [];
const creados = [];
let recibidas = 0;

const nombreLoc = (id) => loc.find((l) => l.id === id)?.nombre ?? '?';

const filasStock = () => todas().flatMap((v) =>
  (v.levels ?? []).map((l) => ({
    id: v.id + l.locationId, cantidad: l.cantidad, costoPromedio: v.costoPromedio,
    location: { id: l.locationId, nombre: nombreLoc(l.locationId) },
    variant: { id: v.id, sku: v.sku, barcode: v.barcode, nombre: v.nombre, precioVenta: v.precioVenta, costoPromedio: v.costoPromedio, stockMinimo: v.stockMinimo, product: { nombre: v.productName, unidad: 'UN' } },
  }))).sort((a, b) => a.cantidad - b.cantidad);

const leerCuerpo = async (req) => {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  const trozos = [];
  for await (const t of req) trozos.push(t);
  try { return JSON.parse(Buffer.concat(trozos).toString() || '{}'); } catch { return {}; }
};

export default async function handler(req, res) {
  // La ruta se saca de la petición y no solo de req.query.ruta: según cómo
  // resuelva Vercel la ruta comodín, ese parámetro puede llegar vacío.
  const u = new URL(req.url ?? '/', 'http://x');
  const { ruta, ...query } = req.query ?? {};
  let partes = [];
  if (!u.pathname.includes('[')) {
    const camino = u.pathname.startsWith('/api') ? u.pathname.slice(4) : u.pathname;
    partes = camino.split('/').filter(Boolean).map(decodeURIComponent);
  }
  if (!partes.length && ruta) partes = (Array.isArray(ruta) ? ruta : [ruta]).map(decodeURIComponent);
  for (const [k, v] of u.searchParams) if (!(k in query)) query[k] = v;

  const p = '/' + partes.join('/');
  const m = req.method;
  const send = (code, obj) => res.status(code).json(obj);

  if (p === '/auth/login') {
    const b = await leerCuerpo(req);
    if (b.password !== 'tickeo2026') return send(401, { message: 'Credenciales inválidas' });
    const correo = String(b.email ?? '');
    const rol = correo.startsWith('caja') ? 'CAJERO' : correo.startsWith('bodega') ? 'BODEGUERO' : correo.startsWith('jefe') ? 'ADMIN' : 'OWNER';
    const user = { userId: 'U1', tenantId: 'T1', email: correo, rol };
    return send(200, { accessToken: jwt({ sub: 'U1', tid: 'T1', email: correo, rol, exp: Math.floor(Date.now() / 1e3) + 28800 }), refreshToken: 'r', user });
  }
  if (p === '/locations') return send(200, loc);
  if (p === '/categories') return send(200, [{ id: 'C1', nombre: 'Poleras' }, { id: 'C2', nombre: 'Pantalones' }]);
  if (p === '/suppliers') return send(200, { items: [{ id: 'S1', razonSocial: 'Textiles del Pacífico Ltda.', activo: true }], total: 1, page: 1, pageSize: 50 });
  if (p === '/stock/valuation') return send(200, loc.map((l) => ({ bodega: l.nombre, unidades: 40, valorCosto: 1250000, valorVenta: 2980000 })));
  if (p === '/stock/low') {
    // Solo variantes que ya tienen stock en alguna bodega: un producto recién
    // dado de alta no tiene ninguna fila, igual que en el backend real, que
    // consulta StockLevel. Recorrerlas sin filtrar reventaba acá.
    const bajas = todas().flatMap((v) => (v.levels ?? [])
      .filter((l) => l.cantidad <= v.stockMinimo)
      .map((l) => ({ variantId: v.id, sku: v.sku, barcode: v.barcode, variante: v.nombre, producto: v.productName, bodega: nombreLoc(l.locationId), cantidad: l.cantidad, stockMinimo: v.stockMinimo, faltante: v.stockMinimo - l.cantidad })));
    return send(200, bajas);
  }
  if (p === '/stock/movements') return send(200, movimientos);
  if (p === '/stock/integrity') return send(200, { ok: true, discrepancias: [] });

  if (p === '/stock/receive' && m === 'POST') {
    const b = await leerCuerpo(req);
    const v = todas().find((x) => x.id === b.variantId);
    if (v) {
      const l = v.levels.find((x) => x.locationId === b.locationId);
      if (l) l.cantidad += b.cantidad; else v.levels.push({ locationId: b.locationId, cantidad: b.cantidad });
    }
    recibidas++;
    return send(201, { id: 'MV' + recibidas, ...b });
  }
  if (p === '/stock') {
    const q = String(query.q ?? '').toLowerCase();
    const lid = query.locationId;
    let f = filasStock();
    if (lid) f = f.filter((r) => r.location.id === lid);
    if (q) f = f.filter((r) => (r.variant.product.nombre + r.variant.sku + r.variant.barcode).toLowerCase().includes(q));
    return send(200, { items: f, total: f.length, page: 1, pageSize: 100 });
  }
  if (partes[0] === 'scan' && partes.length === 2) {
    const code = decodeURIComponent(partes[1]);
    const v = todas().find((x) => x.barcode === code);
    if (!v) return send(200, { barcode: code, found: false });
    return send(200, { barcode: code, found: true, variant: { id: v.id, sku: v.sku, name: v.nombre ?? '', productName: v.productName, salePrice: v.precioVenta, unit: 'UN', stock: (v.levels ?? []).map((l) => ({ locationId: l.locationId, locationName: nombreLoc(l.locationId), quantity: l.cantidad })) } });
  }
  if (p === '/products' && m === 'GET') {
    const q = String(query.q ?? '').toLowerCase();
    const todos = [...productos, ...creados];
    const items = q ? todos.filter((x) => (x.nombre + (x.marca ?? '')).toLowerCase().includes(q)) : todos;
    return send(200, { items, total: items.length, page: 1, pageSize: 50 });
  }
  if (p === '/products' && m === 'POST') {
    const b = await leerCuerpo(req);
    const nuevo = { id: 'P' + (creados.length + 10), nombre: b.nombre, marca: b.marca ?? null, unidad: b.unidad, afectoIva: b.afectoIva, activo: true, tipo: b.tipo, category: null,
      variants: (b.variantes ?? []).map((v, i) => ({ id: 'NV' + creados.length + '-' + i, sku: v.sku || `AUTO-${i}`, barcode: v.barcode || ean(500 + i), nombre: v.nombre ?? null, precioVenta: v.precioVenta, costoPromedio: 0, stockMinimo: v.stockMinimo ?? 0, activo: true, levels: [] })) };
    creados.push(nuevo);
    productos.push(nuevo);
    return send(201, nuevo);
  }
  if (p === '/purchases' && m === 'POST') {
    const b = await leerCuerpo(req);
    return send(201, { id: 'PU1', estado: 'DRAFT', ...b, items: (b.items ?? []).map((x, i) => ({ id: 'PI' + i, ...x, subtotal: x.cantidad * x.costoUnitario })) });
  }
  if (partes[0] === 'purchases' && partes[2] === 'receive') {
    return send(201, { id: partes[1], estado: 'RECEIVED', items: [] });
  }
  if (p === '/counts' && m === 'GET') return send(200, conteos);
  if (p === '/counts' && m === 'POST') {
    const b = await leerCuerpo(req);
    const c = { id: 'CT' + (conteos.length + 1), estado: 'OPEN', nombre: b.nombre ?? null, abiertoEn: new Date().toISOString(), cerradoEn: null, locationId: b.locationId, location: { nombre: nombreLoc(b.locationId) }, items: [], _count: { items: 0 } };
    conteos.unshift(c);
    return send(201, c);
  }
  if (partes[0] === 'counts' && partes.length === 2) {
    return send(200, conteos.find((c) => c.id === partes[1]) ?? {});
  }
  if (partes[0] === 'counts' && partes[2] === 'scan') {
    const b = await leerCuerpo(req);
    const c = conteos.find((x) => x.id === partes[1]);
    if (!c) return send(404, { message: 'Conteo no encontrado' });
    const v = todas().find((x) => x.id === b.variantId);
    const sistema = v?.levels?.find((l) => l.locationId === c.locationId)?.cantidad ?? 0;
    const item = { id: 'CI' + (c.items.length + 1), variantId: b.variantId, cantidadSistema: sistema, cantidadContada: b.cantidadContada, diferencia: b.cantidadContada - sistema, variant: { sku: v?.sku, barcode: v?.barcode, nombre: v?.nombre, product: { nombre: v?.productName } } };
    c.items = [...c.items.filter((x) => x.variantId !== b.variantId), item];
    c._count = { items: c.items.length };
    return send(201, item);
  }
  if (partes[0] === 'counts' && partes[2] === 'close') {
    const c = conteos.find((x) => x.id === partes[1]);
    if (!c) return send(404, { message: 'Conteo no encontrado' });
    c.estado = 'CLOSED';
    c.cerradoEn = new Date().toISOString();
    const dif = c.items.filter((i) => i.diferencia !== 0);
    c.resumen = { contados: c.items.length, conDiferencia: dif.length,
      unidadesFaltantes: dif.filter((i) => i.diferencia < 0).reduce((s, i) => s - i.diferencia, 0),
      unidadesSobrantes: dif.filter((i) => i.diferencia > 0).reduce((s, i) => s + i.diferencia, 0) };
    return send(201, c);
  }
  // El diagnóstico va en el 404 a propósito: si la ruta comodín vuelve a
  // resolverse distinto, se ve en la respuesta sin tener que leer registros.
  return send(404, { message: 'No existe /api' + p, visto: { url: req.url, metodo: m, partes } });
}
