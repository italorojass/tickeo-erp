// Cargar el .env a mano no es opcional: cuando existe un archivo de
// configuración, la CLI de Prisma deja de leerlo por su cuenta, y desde la
// versión 7 deja de leerlo en cualquier caso. Sin esta línea, DATABASE_URL
// llega vacía y los errores de conexión mencionan la base como
// "(not available)", que es un rastro muy difícil de seguir.
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma 7 deja de leer la configuración desde package.json.
 * Dejarla aquí evita tener que migrarla después.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { seed: 'ts-node -T prisma/seed.ts' },
});
