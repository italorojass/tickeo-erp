# apps/web

La aplicación Angular va aquí (parte 1, siguiente paso).

Pantallas previstas:

- **Escanear**: un solo campo con foco permanente que recibe tanto la ráfaga de
  teclas de la pistola USB como la lectura de la cámara del teléfono.
- **Catálogo**: productos con sus variantes, precios y stock por bodega.
- **Recepción**: escanear, teclear cantidad y costo, confirmar.
- **Toma de inventario**: recorrer la bodega escaneando, cerrar y ver el descuadre.
- **Panel**: bajo mínimo, valorización, últimos movimientos.

El consumo de la API usa los tipos de `packages/shared`, así que un cambio en el
contrato rompe la compilación del frontend en vez de fallar en producción.
