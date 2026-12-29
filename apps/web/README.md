# @tickeo/web

La interfaz del inventario. Angular 22 sin zone.js: el estado vive en señales y
la detección de cambios corre solo cuando una señal se mueve.

```bash
pnpm dev:web          # http://localhost:4200, con la API en :3000
```

El `proxy.conf.json` manda `/api` al backend, así que no hay CORS ni variables
de entorno que tocar en desarrollo.

## Lo que había que resolver

**Que la pistola funcione sin tocar nada.** Una pistola USB es un teclado: teclea
el código a toda velocidad y aprieta Enter. `core/scanner.ts` escucha a nivel de
documento y separa a la pistola de una persona midiendo el tiempo entre teclas
—bajo 60 ms seguidos es una máquina—. Por eso en Escanear y en Recepción se
dispara y aparece el producto sin haber hecho clic en ningún campo antes. Un
`input` marcado `data-sin-pistola` queda excluido, para poder escribir cantidades
y costos sin que el lector se los coma.

**Que el teléfono sirva igual.** El mismo servicio usa `BarcodeDetector` donde
existe y cae a `@zxing/browser` donde no, con la misma salida. La pantalla no
sabe de dónde vino el código.

**Que escanear algo desconocido no sea un callejón.** Si el código no está en el
catálogo, la pantalla ofrece crearlo y el alta llega con el código ya puesto. Es
el camino de cargar mercadería nueva sin salir de la bodega.

## Pantallas

| Ruta | Para qué |
|---|---|
| `/entrar` | Acceso. Las cuentas de demo están a un clic. |
| `/panel` | Lo que está bajo el mínimo, últimos movimientos y valorización. |
| `/escanear` | Consulta por código y entrada rápida al stock. |
| `/catalogo`, `/producto/nuevo` | Productos con variantes, talla y color. |
| `/stock` | Saldos por bodega, lo más bajo primero. |
| `/recepcion` | Carga por escaneo; el stock se mueve recién al confirmar. |
| `/conteo`, `/conteo/:id` | Inventario físico y su descuadre. |

La navegación se filtra por rol y los guards repiten el filtro, porque escribir
la ruta a mano no debería alcanzar.

## Dos cosas que conviene no repetir

Mutar un objeto que está **dentro** de un arreglo guardado en una señal no
cambia la referencia, así que ningún `computed` que dependa de ella se entera.
En Recepción eso dejaba el botón de confirmar bloqueado para siempre aunque los
costos estuvieran escritos. Las ediciones de esa tabla entran por `setCantidad`
y `setCosto`, que reemplazan el arreglo.

Leer un `input.required()` en el cuerpo del constructor lanza: Angular asigna
los inputs después de construir el componente. Dentro de una promesa el error se
traga solo y la pantalla se queda en «Cargando…» sin decir nada. La carga que
depende de un input va en un `effect()`.

## Verificación

41 comprobaciones de extremo a extremo contra una API simulada que replica el
contrato de NestJS: acceso, panel, escaneo con pistola, alta desde un código
desconocido, recepción de dos líneas con repetición, stock, inventario físico y
el filtrado por rol. La pistola se simula tecleando a 12 ms por carácter.
