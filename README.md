# TICKEO ERP

Inventario, costos y documentos tributarios para comercios chilenos.

Backend en **NestJS + Prisma + PostgreSQL**, frontend en **Angular**, todo en
TypeScript dentro de un monorepo.

Estado actual: **parte 1 de 3 — el núcleo de inventario**.

| Parte | Qué incluye | Estado |
|---|---|---|
| 1. Inventario | Catálogo con variantes, bodegas, recepciones, ajustes, traslados, toma de inventario, costo promedio ponderado | en curso |
| 2. Caja y finanzas | Venta, cierre de caja, integración con POS (Transbank, SumUp, MercadoPago, BancoEstado), márgenes y flujo de caja | pendiente |
| 3. Boleta electrónica | Emisión directa al SII: certificado digital, CAF, firma XMLDSIG, timbre TED, libro de ventas diarias | pendiente |

---

## Las dos decisiones que explican el diseño

### El stock es un libro mayor, no un número

La tentación es guardar `cantidad` en el producto y sumarle o restarle. Eso
funciona hasta el primer descuadre, y entonces nadie puede responder la única
pregunta que importa: *¿en qué momento se perdieron esas seis unidades?*

Aquí `stock_movements` es append-only. Nadie actualiza ni borra un movimiento;
corregir un error es escribir el movimiento contrario, igual que un asiento
contable. `stock_levels` es la proyección del saldo actual, y se actualiza en la
**misma transacción** que el movimiento, así que no puede quedar desfasada.

Cada movimiento guarda además una fotografía del saldo y del costo justo después
de aplicarse. Con eso se audita el libro sin recalcularlo entero, y se detecta si
alguien tocó la base por fuera del servicio: `GET /api/stock/integrity` compara
la suma del libro contra la proyección y devuelve las diferencias.

### El costo promedio se guarda en milésimas de peso

El peso chileno no tiene decimales, pero el costo promedio sí los necesita. Si
entran 3 unidades a $1.000 y 1 a $1.100, el promedio exacto es $1.025. Redondear
a entero en cada movimiento va acumulando error, y al cabo de un mes el margen
que muestra el sistema no es el margen del negocio.

Los costos se guardan como `CLP * 1000`. Los precios de venta, en pesos enteros.

---

## Modelo de datos

```
Tenant (comercio)
 ├─ User            OWNER · ADMIN · BODEGUERO · CAJERO · LECTOR
 ├─ Location        tienda o bodega
 ├─ Category        árbol
 ├─ Supplier
 ├─ Product         ─── ProductVariant   ← la unidad de stock (SKU + código de barras)
 │                        ├─ StockMovement   libro mayor, append-only
 │                        └─ StockLevel      saldo por variante y bodega
 ├─ Purchase        ─── PurchaseItem     recepción de mercadería
 ├─ StockCount      ─── StockCountItem   toma de inventario
 └─ AuditLog
```

**Por qué siempre hay variantes.** Un producto simple tiene exactamente una
variante y la interfaz la esconde; una polera tiene una por talla y color. El
código de barras y el precio viven en la variante porque es lo que el escáner lee
y lo que la caja cobra. Agregar variantes después obliga a migrar todo el stock,
así que el modelo las contempla desde el primer día.

**Multi-tenant por columna.** Cada fila lleva `tenantId` y las claves únicas van
compuestas con él, de modo que dos comercios pueden usar el mismo SKU. Un cliente
que exija su propia base se despliega igual, sin cambiar una línea.

---

## Escaneo: pistola y teléfono

Las dos vías llegan al mismo endpoint, `GET /api/scan/:barcode`.

**Pistola USB.** No necesita driver ni integración: se comporta como un teclado y
"escribe" el código seguido de Enter. El frontend solo escucha un campo con foco
y detecta la ráfaga de teclas.

**Cámara del teléfono.** `BarcodeDetector` donde el navegador lo soporta, con
ZXing como respaldo.

Se aceptan EAN-13, EAN-8 y UPC-A, que se normaliza a 13 dígitos. **El dígito
verificador se valida antes de tocar el stock**: un dígito mal leído descontaría
el producto equivocado, y ese error es muy caro de encontrar después.

Los productos sin código de fábrica (fruta, granel, fabricación propia) reciben
uno interno con prefijo `29`, que GS1 reserva para uso del comercio y por lo
tanto nunca choca con un código real.

---

## Idempotencia

Una pistola puede disparar dos veces. Una red lenta invita al doble clic. Por eso
las escrituras de stock aceptan `idempotencyKey`: el segundo intento devuelve el
movimiento original en vez de duplicar inventario. En recepciones la clave se
arma sola por línea (`purchase:<id>:<item>`), así que confirmar dos veces la
misma recepción no ingresa el doble.

---

## Roles con efecto real

La comprobación ocurre en el servidor. Un cajero que llame el endpoint de ajuste
a mano recibe un 403, no una interfaz sin el botón.

| | catálogo | recibir | ajustar y mermar | traslados | conteo | usuarios |
|---|---|---|---|---|---|---|
| OWNER | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| ADMIN | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| BODEGUERO | ver | ✓ | — | ✓ | ✓ | — |
| CAJERO | ver | — | — | — | — | — |
| LECTOR | ver | — | — | — | — | — |

---

## Levantarlo

```bash
pnpm setup     # crea el .env, instala, levanta PostgreSQL, migra y siembra
pnpm dev       # API  en http://localhost:3000/api
pnpm dev:web   # web  en http://localhost:4200   (en otra terminal)
```

La web habla con la API por un proxy, así que no hay CORS que configurar ni
variables que tocar: basta con tener las dos corriendo.

`pnpm setup` funciona desde un clon recién bajado, sin `pnpm install` previo:
solo usa módulos nativos de Node y se encarga él mismo de instalar. El orden
importa, porque crea el `.env` antes de instalar.

Es idempotente: correrlo dos veces no rompe nada. Genera un `JWT_SECRET`
aleatorio, reutiliza el PostgreSQL que ya tengas escuchando y, si no hay
ninguno, levanta el contenedor de `docker-compose.yml`.

Un detalle que conviene saber: `pnpm install` reconstruye `node_modules` y se
lleva por delante el cliente generado de Prisma. Por eso `dev`, `build`,
`db:migrate` y `db:seed` lo regeneran antes de correr. Cuesta unos segundos y
evita el error `@prisma/client did not initialize yet`, que aparece lejos de su
causa real.

Si prefieres hacerlo a mano, o no tienes Docker:

```bash
cp apps/api/.env.example apps/api/.env   # ajusta JWT_SECRET
createdb tickeo
psql -d tickeo -f apps/api/prisma/migrations/20261222120000_init/migration.sql
pnpm db:seed
pnpm dev
```

El SQL de la migración es autocontenido y se puede pegar tal cual en pgAdmin o
DBeaver: crea los ocho tipos enumerados, las quince tablas, los cuarenta y cinco
índices y las treinta claves foráneas.

Para empezar de cero en cualquier momento: `pnpm db:reset`.

Documentación interactiva en `http://localhost:3000/api/docs`.

Todo junto en contenedores:

```bash
JWT_SECRET=$(openssl rand -hex 32) docker compose up --build
```

### Cuentas de demostración

Contraseña `tickeo2026` para todas.

| Correo | Rol |
|---|---|
| `dueno@vestir.cl` | OWNER |
| `jefe@vestir.cl` | ADMIN |
| `bodega@vestir.cl` | BODEGUERO |
| `caja@vestir.cl` | CAJERO |

---

## Endpoints

| | |
|---|---|
| `POST /api/auth/login` | inicia sesión |
| `GET /api/scan/:barcode` | busca por código de barras, con stock por bodega |
| `GET /api/products` | catálogo paginado, busca por nombre, SKU o código |
| `POST /api/products` | crea producto con sus variantes |
| `GET /api/stock` | saldos, ordenados por los más bajos |
| `GET /api/stock/low` | bajo el mínimo: la lista de compras de la semana |
| `GET /api/stock/valuation` | cuánta plata hay parada en bodega |
| `GET /api/stock/integrity` | comprueba que los saldos cuadren con el libro |
| `POST /api/stock/receive` | recepción rápida escaneando |
| `POST /api/stock/adjust` | ajuste o merma, con motivo obligatorio |
| `POST /api/stock/transfer` | traslado entre bodegas, en una transacción |
| `POST /api/purchases` | recepción en borrador |
| `POST /api/purchases/:id/receive` | confirma e ingresa el stock |
| `POST /api/counts` | abre toma de inventario |
| `POST /api/counts/:id/close` | cierra y cuadra con lo contado |

---

## Pruebas

```bash
pnpm --filter @tickeo/shared test   # códigos de barras, RUT, IVA, roles
pnpm --filter @tickeo/api test
pnpm --filter @tickeo/web test
```

El núcleo de stock se verificó contra PostgreSQL 16 real cubriendo: el promedio
ponderado y su precisión acumulada a cien movimientos, el rechazo de stock
negativo, la idempotencia, el aislamiento entre comercios, y treinta ventas
simultáneas sobre veinte unidades disponibles —veinte pasan, diez se rechazan, el
saldo final es cero y nunca negativo.

La interfaz se verificó con 41 comprobaciones de extremo a extremo en un
navegador real contra una API simulada que replica el contrato de NestJS,
simulando la pistola a 12 ms por carácter. Detalle en
[`apps/web/README.md`](apps/web/README.md).

---

## Sobre el SII

La emisión es **directa**, sin proveedor intermediario: sin costo por documento y
con control del formato. Implica certificado digital, folios CAF, firma XMLDSIG,
timbre TED y el proceso de certificación ante el SII, que toma semanas. El módulo
de la parte 3 se diseñó para alojar eso detrás de una interfaz, de modo que el
resto del sistema no sepa cómo se firma un DTE.

Antes de emitir en producción el comercio necesita estar certificado como emisor
electrónico y tener su certificado digital vigente.

---

## Despliegue

### Dónde conviene que viva el backend

El repositorio trae configuración para **Vercel** (`vercel.json` y `api/index.ts`),
que sirve perfectamente para mostrar el sistema funcionando. Vale la pena saber
qué se gana y qué se pierde ahí.

Vercel ejecuta funciones, no procesos. Para este backend eso tiene tres
consecuencias:

- **Arranque en frío.** Levantar el contenedor de dependencias de NestJS toma
  entre uno y tres segundos. El endpoint de escaneo es justamente el que un
  cajero dispara con la pistola esperando respuesta inmediata, así que la
  primera lectura después de un rato de inactividad se va a sentir lenta.
- **Conexiones a la base.** Cada invocación puede abrir la suya, de modo que la
  base tiene que estar detrás de un pooler y Prisma necesita saberlo
  (`?pgbouncer=true&connection_limit=1`). Las migraciones, en cambio, exigen
  conexión directa: de ahí que haya dos variables.
- **Los bloqueos de fila siguen funcionando.** `SELECT ... FOR UPDATE` dentro de
  una transacción explícita es compatible con un pooler en modo transacción, así
  que la garantía de concurrencia del libro mayor se mantiene.

Para producción con tráfico real de caja, un proceso persistente es mejor
compañía: Render, Fly.io o un VPS. El cambio es de configuración, no de código.
El frontend Angular, en cambio, calza perfecto con Vercel.

### Variables de entorno

| Variable | Para qué |
|---|---|
| `DATABASE_URL` | Conexión de la aplicación. En serverless, al pooler. |
| `DIRECT_URL` | Conexión directa, solo para migraciones. |
| `JWT_SECRET` | Firma de los tokens. Mínimo 32 caracteres aleatorios. |
| `CORS_ORIGIN` | Orígenes permitidos, separados por coma. |

### Si ya tienes PostgreSQL instalado

`pnpm setup` detecta el servidor por el puerto, pero las credenciales recién se
comprueban al migrar. Si tu PostgreSQL no tiene el usuario que espera el
proyecto, créalo:

```bash
psql -U postgres -c "CREATE USER tickeo WITH PASSWORD 'tickeo';"
psql -U postgres -c "CREATE DATABASE tickeo OWNER tickeo;"
```

O apunta `DATABASE_URL` y `DIRECT_URL` a un usuario que ya exista. Si su
contraseña lleva `@`, `/`, `:` o espacios, hay que codificarla: `Cl@ve rara` se
escribe `Cl%40ve%20rara`.

### Base de datos en la nube

Vercel no provee PostgreSQL propio. Las opciones habituales son Neon o Supabase,
ambas con plan gratuito suficiente para demostrar el sistema. Una vez creada:

```bash
DATABASE_URL="<url directa>" DIRECT_URL="<url directa>" pnpm db:migrate
DATABASE_URL="<url directa>" DIRECT_URL="<url directa>" pnpm db:seed
```

Las migraciones se corren con la URL directa; recién después se configura la del
pooler en Vercel para la aplicación.
