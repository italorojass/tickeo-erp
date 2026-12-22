import { defineConfig } from 'prisma/config';

/**
 * Prisma 7 deja de leer la configuración desde package.json.
 * Dejarla aquí evita tener que migrarla después.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { seed: 'ts-node -T prisma/seed.ts' },
});
